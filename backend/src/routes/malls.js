import { Router } from 'express';
import { db } from '../config/db.js';
import { attachOptionalUser, requireAuth } from '../middleware/auth.js';
import { findActiveTrip } from '../services/trips.js';
import { alternativeReasons, countsFromRow, demandFromCounts, recommendationText } from '../services/demand.js';

const router = Router();
async function logInteraction(userId, mallId, type) {
  await db.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [userId || null, mallId, type]);
}
async function demandFor(mallId) {
  const [rows] = await db.execute(`SELECT
    SUM(interaction_type = 'search') searches, SUM(interaction_type = 'view') views,
    SUM(interaction_type = 'navigation') navigationRequests, SUM(interaction_type = 'favourite') favourites
    FROM interaction_logs WHERE mall_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)`, [mallId]);
  return demandFromCounts(countsFromRow(rows[0]));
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

function rankMalls(malls, preferenceByMall) {
  return malls
    .map((mall) => ({
      ...mall,
      preferenceScore: preferenceByMall.get(mall.id) || 0,
      recommendationScore: (preferenceByMall.get(mall.id) || 0) * 5 - mall.demand.score
    }))
    .sort((a, b) => b.recommendationScore - a.recommendationScore);
}

async function alternativesFor(userId, excludedMallId, currentDemand, plannedTrip = false) {
  const [malls] = await db.execute('SELECT id, name, city FROM malls WHERE id <> ?', [excludedMallId]);
  const { map, hasHistory } = await preferenceMap(userId);
  const withDemand = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
  return rankMalls(withDemand, map).slice(0, 2).map((mall) => ({
    ...mall,
    reasons: alternativeReasons({ currentDemand, alternative: mall, hasHistory, plannedTrip })
  }));
}

async function createDemandChangeNotification(userId, mallId, previous, current) {
  if (!userId || current.score <= previous.score || current.level === previous.level) return null;
  if (!['high', 'very_high'].includes(current.level)) return null;
  const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
  const name = malls[0]?.name || 'This mall';
  const active = await findActiveTrip(userId);
  const message = active && Number(active.mallId) === Number(mallId)
    ? `Your planned trip may be affected. ${name} estimated parking demand has increased to ${current.label.toUpperCase()} based on recent application activity. Consider an alternative mall.`
    : `${name} has moved to ${current.label.toLowerCase()} based on recent app activity.`;
  const [result] = await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [userId, mallId, message]);
  return { id: result.insertId, mallId: Number(mallId), message, isRead: false };
}

router.get('/', attachOptionalUser, async (req, res, next) => {
  try {
    const query = `%${req.query.q || ''}%`;
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls WHERE name LIKE ? OR city LIKE ? ORDER BY name', [query, query]);
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.post('/search', attachOptionalUser, async (req, res, next) => {
  try {
    const term = String(req.body.query || '').trim();
    if (!term) return res.status(400).json({ message: 'Enter a mall or city to search.' });
    const query = `%${term}%`;
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls WHERE name LIKE ? OR city LIKE ? ORDER BY name', [query, query]);
    await Promise.all(malls.map((mall) => logInteraction(req.user?.id, mall.id, 'search')));
    const enriched = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    res.json(enriched);
  } catch (error) { next(error); }
});

router.get('/for-you', requireAuth, async (req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours FROM malls ORDER BY name');
    const { map, hasHistory } = await preferenceMap(req.user.id);
    const withDemand = await Promise.all(malls.map(async (mall) => ({ ...mall, demand: await demandFor(mall.id) })));
    const active = await findActiveTrip(req.user.id);
    const activeDemand = active ? await demandFor(active.mallId) : null;
    const useTripAlternatives = active && activeDemand && ['high', 'very_high'].includes(activeDemand.level);
    const ranked = useTripAlternatives
      ? await alternativesFor(req.user.id, active.mallId, activeDemand, true)
      : rankMalls(withDemand, map).slice(0, 2).map((mall) => ({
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
      activeTrip: active ? { ...active, demand: activeDemand } : null,
      recommendations: ranked
    });
  } catch (error) { next(error); }
});

router.get('/:id', attachOptionalUser, async (req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, address, city, opening_hours, description FROM malls WHERE id = ?', [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute('SELECT id, name, total_bays, rate_description, operating_hours FROM parking_facilities WHERE mall_id = ?', [req.params.id]);
    const demand = await demandFor(req.params.id);
    const { hasHistory } = await preferenceMap(req.user?.id);
    const active = req.user?.id ? await findActiveTrip(req.user.id) : null;
    const plannedHere = Boolean(active && Number(active.mallId) === Number(req.params.id));
    const alternatives = await alternativesFor(
      req.user?.id,
      req.params.id,
      demand,
      plannedHere && ['high', 'very_high'].includes(demand.level)
    );
    res.json({
      ...malls[0],
      parking,
      demand,
      recommendation: recommendationText(demand),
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
    const notification = await createDemandChangeNotification(req.user?.id, req.params.id, previousDemand, demand);
    res.status(201).json({ demand, notification });
  } catch (error) { next(error); }
});

router.get('/:id/recommendation', requireAuth, async (req, res, next) => {
  try {
    const demand = await demandFor(req.params.id);
    const alternatives = await alternativesFor(req.user.id, req.params.id, demand);
    res.json({ mallId: Number(req.params.id), demand, text: recommendationText(demand), alternatives });
  } catch (error) { next(error); }
});

export default router;
