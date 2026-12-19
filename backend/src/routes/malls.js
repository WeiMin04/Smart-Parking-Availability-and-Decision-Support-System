import { notifyActive } from '../services/monitor.js';
import { journey, quote } from '../services/journey.js';
import { Router } from 'express';
import { db } from '../config/db.js';
import { attachOptionalUser, requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { findActiveTrip } from '../services/trips.js';
import {
  alternativeReasons,
  demandFor,
  forecastsForMall,
  loadDemandContext,
  loadPopularMalls,
  resolvePopularSource,
  rankMalls,
  recommendedVisitingTime,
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
import { displayRateBundle, pricingContext, ratesForMallIds } from '../services/parkingRates.js';
import { computeRouteMetrics } from '../services/routeEta.js';
import { eventTodayForMall } from '../services/events.js';

const router = Router();
const searchLimiter = createRateLimiter({ windowMs: 60_000, max: 40, keyPrefix: 'mall_search', message: 'Too many searches. Please pause briefly.' });
const interactionLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'mall_interaction', message: 'Too many interaction requests. Please slow down.' });
const reportLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 15, keyPrefix: 'mall_report', message: 'Too many situation reports. Please try again later.' });
const MALL_LIST_SQL = `SELECT m.id, m.name, m.address, m.city, m.opening_hours,
    m.latitude, m.longitude, m.status,
    p.rate_description AS parking_rate, p.layout_description AS parking_layout
  FROM malls m
  LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'`;
const ACTIVE_MALL = "m.status = 'active'";

function toCoord(mall) {
  if (mall.latitude == null || mall.longitude == null) return null;
  const lat = Number(mall.latitude);
  const lng = Number(mall.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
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
  if (!userId) return { map: new Map(), hasHistory: false, favouriteIds: new Set() };
  // Recency-weighted behavioural preference. Cancelled trips are excluded as positive intent.
  const [preferences] = await db.execute(`SELECT mall_id,
      SUM(
        CASE interaction_type
          WHEN 'favourite' THEN 12
          WHEN 'arrival' THEN 10
          WHEN 'navigation' THEN 8
          WHEN 'planning' THEN 6
          WHEN 'search' THEN 2
          WHEN 'view' THEN 1.5
          ELSE 0
        END
        * CASE
            WHEN created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1
            WHEN created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY) THEN 0.7
            ELSE 0.4
          END
      ) AS preference_score
    FROM interaction_logs
    WHERE user_id = ?
      AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      AND interaction_type IN ('search', 'view', 'navigation', 'favourite', 'planning', 'arrival')
    GROUP BY mall_id`, [userId]);
  const [favourites] = await db.execute('SELECT mall_id FROM saved_malls WHERE user_id = ?', [userId]);
  const map = new Map(preferences.map((row) => [row.mall_id, Number(row.preference_score) || 0]));
  for (const row of favourites) {
    const id = Number(row.mall_id);
    map.set(id, Math.max(map.get(id) || 0, 40));
  }
  return {
    map,
    hasHistory: [...map.values()].some((score) => score > 0),
    favouriteIds: new Set(favourites.map((row) => Number(row.mall_id)))
  };
}

async function loadUserRankingPrefs(userId) {
  if (!userId) {
    return {
      preferredMaxCost: null,
      preferredMaxDistanceKm: null,
      preferLowCrowding: false,
      usualMallId: null
    };
  }
  const [[profile]] = await db.execute(
    `SELECT usual_mall_id AS usualMallId,
      preferred_max_cost AS preferredMaxCost,
      preferred_max_distance_km AS preferredMaxDistanceKm,
      prefer_low_crowding AS preferLowCrowding
     FROM users WHERE id = ?`,
    [userId]
  );
  return {
    preferredMaxCost: profile?.preferredMaxCost != null ? Number(profile.preferredMaxCost) : null,
    preferredMaxDistanceKm: profile?.preferredMaxDistanceKm != null ? Number(profile.preferredMaxDistanceKm) : null,
    preferLowCrowding: Boolean(profile?.preferLowCrowding),
    usualMallId: profile?.usualMallId != null ? Number(profile.usualMallId) : null
  };
}

async function attachRateBundles(malls, plan = journey({}, 0)) {
  const ids = malls.map((mall) => Number(mall.id));
  const map = await ratesForMallIds(ids, plan.arrival);
  return malls.map((mall) => {
    const bundle = map.get(Number(mall.id));
    const display = displayRateBundle(bundle);
    return {
      ...mall,
      rateBundle: bundle || null,
      estimatedCost: quote(bundle, plan),
      structuredRate: display,
      parking_rate: display.available ? display.summary : (mall.parking_rate || null)
    };
  });
}

function withDemand(malls, context, horizonHours = 1) {
  return malls.map((mall) => ({ ...mall, demand: snapshotForMall(context, mall.id, horizonHours) }));
}

async function loadSituationNotes() {
  const [rows] = await db.execute(
    `SELECT id, mall_id AS mallId, kind, detail, created_at AS createdAt
     FROM situation_reports
     WHERE hidden_at IS NULL AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
     ORDER BY created_at DESC`,
    [SITUATION_TTL_MINUTES]
  );
  return groupSituationNotes(rows);
}

async function alternativesFor(userId, excludedMallId, currentDemand, plannedTrip = false, context, plannedMallId = null, plan = journey()) {
  const demandContext = context || await loadDemandContext();
  const [malls] = await db.execute(
    `SELECT m.id, m.name, m.city, m.address, m.latitude, m.longitude, m.opening_hours, p.rate_description AS parking_rate
     FROM malls m LEFT JOIN parking_facilities p ON p.mall_id = m.id AND p.status = 'active'
     WHERE m.id <> ? AND m.status = 'active'`,
    [excludedMallId]
  );
  const { map, hasHistory, favouriteIds } = await preferenceMap(userId);
  const prefs = await loadUserRankingPrefs(userId);
  const [originRows] = await db.execute('SELECT latitude, longitude FROM malls WHERE id = ?', [excludedMallId]);
  const origin = toCoord(originRows[0] || {});
  const withRates = await attachRateBundles(withDemand(malls, demandContext, plan.horizon).map((mall) => withDistance(mall, origin)), plan);
  const nearbyPool = origin
    ? withRates.filter((mall) => mall.distanceKm != null && mall.distanceKm <= 8)
    : withRates;
  const pool = nearbyPool.length ? nearbyPool : withRates;
  const ranked = rankMalls(pool, map, {
    hasHistory,
    plannedMallId,
    currentDemand,
    preferLowCrowding: prefs.preferLowCrowding,
    preferredMaxCost: prefs.preferredMaxCost,
    preferredMaxDistanceKm: prefs.preferredMaxDistanceKm,
    favouriteIds
  });
  return ranked.slice(0, 3).map((mall) => ({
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
  return plannedHere ? notifyActive(active, demandRose ? 'risk' : 'forecast', message) : null;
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

router.post('/search', searchLimiter, attachOptionalUser, async (req, res, next) => {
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
    const { map, hasHistory, favouriteIds } = await preferenceMap(req.user.id);
    const prefs = await loadUserRankingPrefs(req.user.id);
    const context = await loadDemandContext();
    const plan = journey(req.query);
    if (!plan) return res.status(400).json({ message: 'Invalid arrival or duration.' });
    const destination = toCoord({ latitude: req.query.destinationLat, longitude: req.query.destinationLng });
    if ((req.query.destinationLat != null || req.query.destinationLng != null) && !destination)
      return res.status(400).json({ message: 'Invalid destination coordinates.' });
    const withScores = await attachRateBundles(withDemand(malls, context, plan.horizon)
      .map(mall => withDistance(mall, destination)), plan);
    if (prefs.usualMallId) favouriteIds.add(Number(prefs.usualMallId));
    const active = await findActiveTrip(req.user.id);
    const activeDemand = active ? snapshotForMall(context, active.mallId, plan.horizon) : null;
    const risingTrip = active && activeDemand && (
      ['high', 'very_high'].includes(activeDemand.level)
      || (activeDemand.forecast?.eligible && ['high', 'very_high'].includes(activeDemand.forecast.level))
    );
    const rankingOptions = {
      hasHistory,
      plannedMallId: active?.mallId,
      currentDemand: activeDemand,
      preferLowCrowding: prefs.preferLowCrowding,
      preferredMaxCost: prefs.preferredMaxCost,
      preferredMaxDistanceKm: prefs.preferredMaxDistanceKm,
      favouriteIds
    };
    const ranked = risingTrip
      ? await alternativesFor(req.user.id, active.mallId, activeDemand, true, context, active.mallId, plan)
      : rankMalls(withScores, map, rankingOptions).map((mall) => ({
        ...mall,
        reasons: [
          ...(mall.highRiskFavourite ? ['Saved favourite — crowding risk is high; consider nearby alternatives'] : []),
          ...alternativeReasons({
            currentDemand: mall.demand,
            alternative: mall,
            hasHistory,
            compareDemand: false
          })
        ].slice(0, 3)
      }));
    const usualId = prefs.usualMallId;
    const recommendations = ranked;
    const notes = await loadSituationNotes();
    const limited = attachSituationNotes(recommendations.slice(0, 8), notes);
    res.json({
      personalised: hasHistory || Boolean(active) || Boolean(usualId) || favouriteIds.size > 0,
      method: 'weighted_mcdm_v1', arrivalAt: plan.arrival, durationMinutes: plan.durationMinutes,
      usualMallId: usualId,
      activeTrip: active ? { ...active, demand: activeDemand } : null,
      recommendations: limited,
      recommendationTotal: recommendations.length,
      hasMore: recommendations.length > 3,
      previewLimit: 3
    });
  } catch (error) { next(error); }
});

router.get('/popular', attachOptionalUser, async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(30, Number(req.query.limit) || 12));
    const source = resolvePopularSource(req.query.source);
    const popular = await loadPopularMalls({ limit, days: 30, source });
    const context = await loadDemandContext();
    const notes = await loadSituationNotes();
    const withScores = await attachRateBundles(withDemand(popular, context));
    const isDemo = source !== 'real';
    res.json({
      windowDays: 30,
      dataSource: source,
      isDemo,
      label: isDemo ? 'Popular Parking (includes demo data)' : 'Popular Parking',
      items: attachSituationNotes(withScores, notes),
      previewLimit: 3
    });
  } catch (error) { next(error); }
});

router.get('/compare', attachOptionalUser, async (req, res, next) => {
  try {
    const raw = String(req.query.mallIds || req.query.ids || '');
    const mallIds = raw.split(',').map((value) => Number(value.trim())).filter((id) => Number.isFinite(id) && id > 0);
    const unique = [...new Set(mallIds)];
    if (unique.length < 2) return res.status(400).json({ message: 'Select 2 or 3 car parks to compare.' });
    if (unique.length > 3) return res.status(400).json({ message: 'You can compare up to 3 car parks.' });
    const placeholders = unique.map(() => '?').join(', ');
    const [malls] = await db.execute(
      `${MALL_LIST_SQL} WHERE ${ACTIVE_MALL} AND m.id IN (${placeholders})`,
      unique
    );
    if (malls.length < 2) return res.status(404).json({ message: 'Not enough matching car parks to compare.' });
    const context = await loadDemandContext();
    const origin = toCoord({ latitude: req.query.originLat, longitude: req.query.originLng });
    if ((req.query.originLat != null || req.query.originLng != null) && !origin)
      return res.status(400).json({ message: 'Invalid origin coordinates.' });
    const now = new Date();
    const plan = journey(req.query, 0, now);
    if (!plan) return res.status(400).json({ message: 'Invalid arrival or duration.' });
    const { durationMinutes } = plan;
    const pricing = pricingContext(plan.arrival);
    const results = [];
    const items = await Promise.all(malls.map(async candidate => {
      const route = origin && toCoord(candidate) ? await computeRouteMetrics(
        { latitude: origin.lat, longitude: origin.lng },
        { latitude: candidate.latitude, longitude: candidate.longitude }
      ) : null;
      const travel = route?.durationInTrafficMinutes ?? route?.durationMinutes ?? 0;
      const visit = journey(req.query, Math.min(1440, Math.round(travel)), now);
      return { candidate, visit, route };
    }));
    const bundles = await ratesForMallIds(unique, null);
    for (const { candidate, visit, route } of items) {
      const mall = withDistance(candidate, origin);
      mall.demand = snapshotForMall(context, mall.id, visit.horizon);
      const visitingTime = recommendedVisitingTime(context.hourly, mall.id, mall.opening_hours);
      const bundle = bundles.get(Number(mall.id));
      const estimatedCost = quote(bundle, visit);
      mall.structuredRate = displayRateBundle({ ...bundle, primary: bundle?.rates.find(r => r.id === estimatedCost.rateId) });
      results.push({
        id: mall.id,
        name: mall.name,
        address: mall.address,
        city: mall.city,
        opening_hours: mall.opening_hours || null,
        demand: mall.demand,
        crowdingLabel: mall.demand?.label || 'Crowding risk unavailable',
        crowdingScore: mall.demand?.score ?? null,
        structuredRate: mall.structuredRate,
        estimatedCost,
        parking_rate: mall.parking_rate || null,
        distanceKm: mall.distanceKm,
        distanceKind: mall.distanceKm != null ? 'straight_line' : null,
        route,
        visitingTime,
        dataNote: 'Values may differ in freshness or confidence. Missing values are shown as not available.'
      });
    }
    res.json({
      maxItems: 3,
      durationMinutes,
      pricingContext: pricing,
      items: unique.map((id) => results.find((item) => Number(item.id) === id)).filter(Boolean)
    });
  } catch (error) { next(error); }
});

router.get('/:id', attachOptionalUser, async (req, res, next) => {
  try {
    const [malls] = await db.execute("SELECT id, name, address, city, opening_hours, description, latitude, longitude, status FROM malls WHERE id = ? AND status = 'active'", [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute("SELECT id, name, total_bays, rate_description, operating_hours, layout_description, status FROM parking_facilities WHERE mall_id = ? AND status = 'active'", [req.params.id]);
    const context = await loadDemandContext();
    const plan = journey(req.query);
    if (!plan) return res.status(400).json({ message: 'Invalid arrival or duration.' });
    const demand = snapshotForMall(context, req.params.id, plan.horizon);
    const forecasts = forecastsForMall(context, req.params.id, demand);
    const { hasHistory, favouriteIds } = await preferenceMap(req.user?.id);
    const active = req.user?.id ? await findActiveTrip(req.user.id) : null;
    const plannedHere = Boolean(active && Number(active.mallId) === Number(req.params.id));
    const alternatives = await alternativesFor(
      req.user?.id,
      req.params.id,
      demand,
      plannedHere && (['high', 'very_high'].includes(demand.level) || ['high', 'very_high'].includes(demand.forecast?.level)),
      context,
      active?.mallId, plan
    );
    const recommendationsByHorizon = {
      0: recommendationText(demand, forecasts[0]),
      1: recommendationText(demand, forecasts[1]),
      2: recommendationText(demand, forecasts[2])
    };
    const notes = await loadSituationNotes();
    const rateMap = await ratesForMallIds([Number(req.params.id)], plan.arrival);
    const rateBundle = rateMap.get(Number(req.params.id));
    const structuredRate = displayRateBundle(rateBundle);
    const visitingTime = recommendedVisitingTime(context.hourly, req.params.id, malls[0].opening_hours);
    const todayEvent = await eventTodayForMall(req.params.id);
    const isFavourite = favouriteIds.has(Number(req.params.id));
    const highRiskFavourite = isFavourite && ['high', 'very_high'].includes(demand.level);
    res.json({
      ...malls[0],
      parking_rate: structuredRate.available ? structuredRate.summary : (parking[0]?.rate_description || null),
      parking_layout: parking[0]?.layout_description || null,
      structuredRate,
      parking,
      demand,
      forecasts,
      visitingTime,
      todayEvent: todayEvent?.title || null,
      todayEventDetail: todayEvent || null,
      recommendation: recommendationsByHorizon[1],
      recommendationsByHorizon,
      alternatives,
      situationNotes: notes.get(Number(req.params.id)) || [],
      personalised: hasHistory,
      isFavourite,
      highRiskFavourite,
      activeTrip: active || null
    });
  } catch (error) { next(error); }
});

router.post('/:id/reports', reportLimiter, requireAuth, async (req, res, next) => {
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

router.post('/:id/interactions', interactionLimiter, attachOptionalUser, async (req, res, next) => {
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
    const plan = journey(req.query);
    if (!plan) return res.status(400).json({ message: 'Invalid arrival or duration.' });
    const demand = snapshotForMall(context, req.params.id, plan.horizon);
    const alternatives = await alternativesFor(req.user.id, req.params.id, demand, false, context, null, plan);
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
