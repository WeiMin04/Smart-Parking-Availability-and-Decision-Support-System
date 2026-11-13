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
import {
  SITUATION_COOLDOWN_MINUTES,
  SITUATION_KINDS,
  SITUATION_TTL_MINUTES,
  attachSituationNotes,
  groupSituationNotes,
  mapSituationRow
} from '../services/situation.js';

const router = Router();
const MALL_LIST_SQL = `SELECT m.id, m.name, m.address, m.city, m.opening_hours,
    m.latitude, m.longitude, m.status,
    p.rate_description AS parking_rate, p.layout_description AS parking_layout
  FROM malls m
  LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'`;
const ACTIVE_MALL = "m.status = 'active'";

function toCoord(mall) {
  const lat = Number(mall.latitude);
  const lng = Number(mall.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function kmBetween(a, b) {
  const earthKm = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

function withDistance(mall, origin) {
  const coord = toCoord(mall);
  const distanceKm = origin && coord ? Math.round(kmBetween(origin, coord) * 10) / 10 : null;
  return { ...mall, distanceKm };
}

async function withNearbyLots(matched, context, notes) {
  const origin = matched[0] ? toCoord(matched[0]) : null;
  const scored = matched.map((mall) => withDistance(mall, origin));
  if (!origin) return attachSituationNotes(withDemand(scored, context), notes);
  const [all] = await db.execute(`${MALL_LIST_SQL} WHERE ${ACTIVE_MALL} ORDER BY m.name`);
  const matchedIds = new Set(matched.map((mall) => Number(mall.id)));
  const nearby = all
    .map((mall) => withDistance(mall, origin))
    .filter((mall) => !matchedIds.has(Number(mall.id)) && mall.distanceKm != null && mall.distanceKm <= 3)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 4)
    .map((mall) => ({ ...mall, nearbyPlace: true }));
  return attachSituationNotes(withDemand([...scored, ...nearby], context), notes);
}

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

async function loadSituationNotes() {
  const [rows] = await db.execute(
    `SELECT id, mall_id AS mallId, kind, detail, created_at AS createdAt
     FROM situation_reports
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
     ORDER BY created_at DESC`,
    [SITUATION_TTL_MINUTES]
  );
  return groupSituationNotes(rows);
}

async function alternativesFor(userId, excludedMallId, currentDemand, plannedTrip = false, context, plannedMallId = null) {
  const demandContext = context || await loadDemandContext();
  const [malls] = await db.execute(
    `SELECT m.id, m.name, m.city, m.address, m.latitude, m.longitude, p.rate_description AS parking_rate
     FROM malls m LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'
     WHERE m.id <> ? AND m.status = 'active'`,
    [excludedMallId]
  );
  const { map, hasHistory } = await preferenceMap(userId);
  const [originRows] = await db.execute('SELECT latitude, longitude FROM malls WHERE id = ?', [excludedMallId]);
  const origin = toCoord(originRows[0] || {});
  const scored = withDemand(malls, demandContext).map((mall) => withDistance(mall, origin));
  const nearbyPool = origin
    ? scored.filter((mall) => mall.distanceKm != null && mall.distanceKm <= 8)
    : scored;
  const pool = nearbyPool.length ? nearbyPool : scored;
  const ranked = rankMalls(pool, map, {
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
      ? `Your planned trip may be affected. ${name} crowding risk has increased to ${current.label.toUpperCase()} based on recent application activity. Consider a nearby Klang Valley car park.`
      : `${name} has moved to ${current.label.toLowerCase()} based on recent app activity.`;
  const [result] = await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [userId, mallId, message]);
  return { id: result.insertId, mallId: Number(mallId), message, isRead: false };
}

router.get('/', attachOptionalUser, async (req, res, next) => {
  try {
    const query = `%${req.query.q || ''}%`;
    const [malls] = await db.execute(`${MALL_LIST_SQL} WHERE ${ACTIVE_MALL} AND (m.name LIKE ? OR m.city LIKE ?) ORDER BY m.name`, [query, query]);
    const context = await loadDemandContext();
    const notes = await loadSituationNotes();
    res.json(attachSituationNotes(withDemand(malls, context), notes));
  } catch (error) { next(error); }
});

router.post('/search', attachOptionalUser, async (req, res, next) => {
  try {
    const term = String(req.body.query || '').trim();
    if (!term) return res.status(400).json({ message: 'Enter a mall or city to search.' });
    const query = `%${term}%`;
    const [malls] = await db.execute(`${MALL_LIST_SQL} WHERE ${ACTIVE_MALL} AND (m.name LIKE ? OR m.city LIKE ?) ORDER BY m.name`, [query, query]);
    await Promise.all(malls.map((mall) => logInteraction(req.user?.id, mall.id, 'search')));
    const context = await loadDemandContext();
    const notes = await loadSituationNotes();
    res.json(await withNearbyLots(malls, context, notes));
  } catch (error) { next(error); }
});

router.get('/for-you', requireAuth, async (req, res, next) => {
  try {
    const [malls] = await db.execute(`${MALL_LIST_SQL} WHERE ${ACTIVE_MALL} ORDER BY m.name`);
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
      : rankMalls(withScores, map, { hasHistory, plannedMallId: active?.mallId, currentDemand: activeDemand }).map((mall) => ({
        ...mall,
        reasons: alternativeReasons({
          currentDemand: mall.demand,
          alternative: mall,
          hasHistory,
          compareDemand: false
        })
      }));
    const [[profile]] = await db.execute('SELECT usual_mall_id AS usualMallId FROM users WHERE id = ?', [req.user.id]);
    const usualId = Number(profile?.usualMallId) || null;
    let recommendations = ranked;
    if (usualId) {
      const usual = withScores.find((mall) => Number(mall.id) === usualId);
      if (usual) {
        const rest = ranked.filter((mall) => Number(mall.id) !== usualId);
        recommendations = [{
          ...usual,
          reasons: ['Your usual car park', ...((usual.reasons || []).filter((reason) => reason !== 'Your usual car park'))].slice(0, 3)
        }, ...rest];
      }
    }
    const notes = await loadSituationNotes();
    res.json({
      personalised: hasHistory || Boolean(active) || Boolean(usualId),
      method: 'multi_criteria',
      usualMallId: usualId,
      activeTrip: active ? { ...active, demand: activeDemand } : null,
      recommendations: attachSituationNotes(recommendations.slice(0, usualId ? 3 : 2), notes)
    });
  } catch (error) { next(error); }
});

router.get('/:id', attachOptionalUser, async (req, res, next) => {
  try {
    const [malls] = await db.execute("SELECT id, name, address, city, opening_hours, description, latitude, longitude, status FROM malls WHERE id = ? AND status = 'active'", [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute("SELECT id, name, total_bays, rate_description, operating_hours, layout_description, status FROM parking_facilities WHERE mall_id = ? AND status = 'active'", [req.params.id]);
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
    const notes = await loadSituationNotes();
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
      situationNotes: notes.get(Number(req.params.id)) || [],
      personalised: hasHistory,
      activeTrip: active || null
    });
  } catch (error) { next(error); }
});

router.post('/:id/reports', requireAuth, async (req, res, next) => {
  try {
    const mallId = Number(req.params.id);
    const [malls] = await db.execute("SELECT id, name FROM malls WHERE id = ? AND status = 'active'", [mallId]);
    if (!malls[0]) return res.status(404).json({ message: 'Car park not found.' });
    const kind = String(req.body.kind || '').trim();
    if (!SITUATION_KINDS[kind]) return res.status(400).json({ message: 'Choose traffic, entrance queue, a closed area, or other.' });
    const detail = String(req.body.detail || '').trim().slice(0, 180);
    if (kind === 'other' && detail.length < 8) return res.status(400).json({ message: 'Add a short note (at least 8 characters) so other drivers know what you saw.' });
    const [recent] = await db.execute(
      `SELECT id FROM situation_reports
       WHERE user_id = ? AND mall_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
       LIMIT 1`,
      [req.user.id, mallId, SITUATION_COOLDOWN_MINUTES]
    );
    if (recent[0]) return res.status(429).json({ message: `Please wait ${SITUATION_COOLDOWN_MINUTES} minutes before sending another note for this car park.` });
    const [result] = await db.execute(
      'INSERT INTO situation_reports (user_id, mall_id, kind, detail) VALUES (?, ?, ?, ?)',
      [req.user.id, mallId, kind, detail || null]
    );
    const [rows] = await db.execute(
      `SELECT id, mall_id AS mallId, kind, detail, created_at AS createdAt FROM situation_reports WHERE id = ?`,
      [result.insertId]
    );
    res.status(201).json({
      report: mapSituationRow(rows[0]),
      message: 'Thanks. Other drivers will see this note for about 45 minutes. It does not change crowding risk.'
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
