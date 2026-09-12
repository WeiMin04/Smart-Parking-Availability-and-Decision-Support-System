import { Router } from 'express';
import { db } from '../config/db.js';
import { attachOptionalUser, requireAuth } from '../middleware/auth.js';
import { findActiveTrip } from '../services/trips.js';
import {
  alternativeReasons,
  demandFor,
  forecastsForMall,
  loadDemandContext,
  rankMalls,
  recommendationText,
  shouldNotifyForecastChange,
  snapshotForMall
} from '../services/demand.js';

const router = Router();
const MALL_LIST_SQL = `SELECT m.id, m.name, m.address, m.city, m.opening_hours,
    p.rate_description AS parking_rate, p.layout_description AS parking_layout
  FROM malls m
  LEFT JOIN parking_facilities p ON p.mall_id = m.id`;

async function logInteraction(userId, mallId, type) {
  await db.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [userId || null, mallId, type]);
}

async function preferenceMap(userId) {
  if (!userId) return { map: new Map(), hasHistory: false };
  const [preferences] = await db.execute(`SELECT mall_id,
      SUM(interaction_type = 'search') * 2 + SUM(interaction_type = 'view') * 3 +
      SUM(interaction_type = 'navigation') * 7 + SUM(interaction_type = 'favourite') AS preference_score
    FROM interaction_logs WHERE user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
    GROUP BY mall_id`, [userId]);
  return {
    map: new Map(preferences.map((row) => [row.mall_id, Number(row.preference_score) || 0])),
    hasHistory: preferences.some((row) => Number(row.preference_score) > 0)
  };
}

function withDemand(malls, context, horizonHours = 1) {
  return malls.map((mall) => ({ ...mall, demand: snapshotForMall(context, mall.id, horizonHours) }));
}

async function alternativesFor(userId, excludedMallId, currentDemand, plannedTrip = false, context, plannedMallId = null) {
  const demandContext = context || await loadDemandContext();
  const [malls] = await db.execute(
    `SELECT m.id, m.name, m.city, p.rate_description AS parking_rate
     FROM malls m LEFT JOIN parking_facilities p ON p.mall_id = m.id
     WHERE m.id <> ?`,
    [excludedMallId]
  );
  const { map, hasHistory } = await preferenceMap(userId);
  const ranked = rankMalls(withDemand(malls, demandContext), map, {
    hasHistory,
    plannedMallId,
    currentDemand
  });
  return ranked.slice(0, 2).map((mall) => ({
    ...mall,
    reasons: alternativeReasons({ currentDemand, alternative: mall, hasHistory, plannedTrip })
  }));
}

async function createDecisionNotification(userId, mallId, previous, current) {
  if (!userId) return null;
  const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
  const name = malls[0]?.name || 'This mall';
  const active = await findActiveTrip(userId);
  const plannedHere = Boolean(active && Number(active.mallId) === Number(mallId));
  const demandRose = current.score > previous.score && current.level !== previous.level && ['high', 'very_high'].includes(current.level);
  const forecastRose = shouldNotifyForecastChange(previous.forecast, current.forecast, plannedHere);
  if (!demandRose && !forecastRose) return null;
  const message = forecastRose && !demandRose
    ? `Your planned trip may be affected. ${name} is usually ${current.forecast.label.toUpperCase()} around your arrival window, based on recent application patterns.`
    : plannedHere
      ? `Your planned trip may be affected. ${name} crowding risk has increased to ${current.label.toUpperCase()} based on recent application activity. Consider a nearby Sunway City car park.`
      : `${name} has moved to ${current.label.toLowerCase()} based on recent app activity.`;
  const [result] = await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [userId, mallId, message]);
  return { id: result.insertId, mallId: Number(mallId), message, isRead: false };
}

router.get('/', attachOptionalUser, async (req, res, next) => {
  try {
    const query = `%${req.query.q || ''}%`;
    const [malls] = await db.execute(`${MALL_LIST_SQL} WHERE m.name LIKE ? OR m.city LIKE ? ORDER BY m.name`, [query, query]);
    const context = await loadDemandContext();
    res.json(withDemand(malls, context));
  } catch (error) { next(error); }
});

router.post('/search', attachOptionalUser, async (req, res, next) => {
  try {
    const term = String(req.body.query || '').trim();
    if (!term) return res.status(400).json({ message: 'Enter a mall or city to search.' });
    const query = `%${term}%`;
    const [malls] = await db.execute(`${MALL_LIST_SQL} WHERE m.name LIKE ? OR m.city LIKE ? ORDER BY m.name`, [query, query]);
    await Promise.all(malls.map((mall) => logInteraction(req.user?.id, mall.id, 'search')));
    const context = await loadDemandContext();
    res.json(withDemand(malls, context));
  } catch (error) { next(error); }
});

router.get('/for-you', requireAuth, async (req, res, next) => {
  try {
    const [malls] = await db.execute(`${MALL_LIST_SQL} ORDER BY m.name`);
    const { map, hasHistory } = await preferenceMap(req.user.id);
    const context = await loadDemandContext();
    const withScores = withDemand(malls, context);
    const active = await findActiveTrip(req.user.id);
    const activeDemand = active ? snapshotForMall(context, active.mallId, 1) : null;
    const risingTrip = active && activeDemand && (
      ['high', 'very_high'].includes(activeDemand.level)
      || ['high', 'very_high'].includes(activeDemand.forecast?.level)
    );
    const ranked = risingTrip
      ? await alternativesFor(req.user.id, active.mallId, activeDemand, true, context, active.mallId)
      : rankMalls(withScores, map, { hasHistory, plannedMallId: active?.mallId, currentDemand: activeDemand }).slice(0, 2).map((mall) => ({
        ...mall,
        reasons: alternativeReasons({
          currentDemand: mall.demand,
          alternative: mall,
          hasHistory,
          compareDemand: false
        })
      }));
    res.json({
      personalised: hasHistory || Boolean(active),
      method: 'multi_criteria',
      activeTrip: active ? { ...active, demand: activeDemand } : null,
      recommendations: ranked
    });
  } catch (error) { next(error); }
});

router.get('/:id', attachOptionalUser, async (req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours, description FROM malls WHERE id = ?', [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute('SELECT id, name, total_bays, rate_description, operating_hours, layout_description FROM parking_facilities WHERE mall_id = ?', [req.params.id]);
    const context = await loadDemandContext();
    const demand = snapshotForMall(context, req.params.id, 1);
    const forecasts = forecastsForMall(context, req.params.id, demand);
    const { hasHistory } = await preferenceMap(req.user?.id);
    const active = req.user?.id ? await findActiveTrip(req.user.id) : null;
    const plannedHere = Boolean(active && Number(active.mallId) === Number(req.params.id));
    const alternatives = await alternativesFor(
      req.user?.id,
      req.params.id,
      demand,
      plannedHere && (['high', 'very_high'].includes(demand.level) || ['high', 'very_high'].includes(demand.forecast?.level)),
      context,
      active?.mallId
    );
    const recommendationsByHorizon = {
      0: recommendationText(demand, forecasts[0]),
      1: recommendationText(demand, forecasts[1]),
      2: recommendationText(demand, forecasts[2])
    };
    res.json({
      ...malls[0],
      parking_rate: parking[0]?.rate_description || null,
      parking_layout: parking[0]?.layout_description || null,
      parking,
      demand,
      forecasts,
      recommendation: recommendationsByHorizon[1],
      recommendationsByHorizon,
      alternatives,
      personalised: hasHistory,
      activeTrip: active || null
    });
  } catch (error) { next(error); }
});

router.post('/:id/interactions', attachOptionalUser, async (req, res, next) => {
  try {
    const type = req.body.type;
    if (!['search', 'view', 'navigation', 'favourite'].includes(type)) return res.status(400).json({ message: 'Unsupported interaction type.' });
    const previousDemand = await demandFor(req.params.id);
    await logInteraction(req.user?.id, req.params.id, type);
    const demand = await demandFor(req.params.id);
    const notification = await createDecisionNotification(req.user?.id, req.params.id, previousDemand, demand);
    res.status(201).json({ demand, notification });
  } catch (error) { next(error); }
});

router.get('/:id/recommendation', requireAuth, async (req, res, next) => {
  try {
    const context = await loadDemandContext();
    const demand = snapshotForMall(context, req.params.id, 1);
    const alternatives = await alternativesFor(req.user.id, req.params.id, demand, false, context);
    res.json({
      mallId: Number(req.params.id),
      demandNow: demand,
      demandForecast: demand.forecast,
      demand: demand,
      message: recommendationText(demand, demand.forecast),
      text: recommendationText(demand, demand.forecast),
      alternatives
    });
  } catch (error) { next(error); }
});

export default router;
