import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { analyticsForMall, funnelFromRow, loadDemandContext, recommendationText, snapshotForMall } from '../services/demand.js';
import {
  isoStamp,
  mixFromRows,
  normalizeRole,
  sqlDate,
  tripRates,
  validateEventBody,
  validateMallBody,
  validateParkingBody
} from '../services/admin.js';

import { SITUATION_TTL_MINUTES } from '../services/situation.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/reports', async (req, res, next) => {
  try {
    const [reports] = await db.execute(
      `SELECT r.id, m.name AS mallName, r.kind, r.detail, r.created_at AS createdAt,
              CASE WHEN r.created_at < DATE_SUB(NOW(), INTERVAL ? MINUTE) THEN 'Expired'
                   WHEN r.hidden_at IS NOT NULL THEN 'Hidden'
                   ELSE 'Active' END AS status
       FROM situation_reports r JOIN malls m ON m.id = r.mall_id
       ORDER BY r.created_at DESC, r.id DESC LIMIT 100`, [SITUATION_TTL_MINUTES]);
    res.json({ reports });
  } catch (error) { next(error); }
});

router.patch('/reports/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || typeof req.body?.hidden !== 'boolean') {
    return res.status(400).json({ message: 'Provide a report ID and a Boolean hidden flag.' });
  }
  try {
    const [result] = await db.execute(
      `UPDATE situation_reports SET hidden_at = IF(?, NOW(), NULL)
       WHERE id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
      [req.body.hidden, id, SITUATION_TTL_MINUTES]);
    if (!result.affectedRows) return res.status(404).json({ message: 'Report missing or expired.' });
    res.sendStatus(204);
  } catch (error) { next(error); }
});

const MALL_FIELDS = 'id, name, address, city, opening_hours AS openingHours, description, latitude, longitude, status, created_at AS createdAt';
const PARKING_FIELDS = 'id, mall_id AS mallId, name, total_bays AS totalBays, rate_description AS rateDescription, operating_hours AS operatingHours, layout_description AS layoutDescription, status';
const PARKING_JOIN_FIELDS = 'p.id, p.mall_id AS mallId, p.name, p.total_bays AS totalBays, p.rate_description AS rateDescription, p.operating_hours AS operatingHours, p.layout_description AS layoutDescription, p.status, m.name AS mallName';
const EVENT_FIELDS = 'e.id, e.mall_id AS mallId, e.title, e.description, e.event_date AS eventDate, e.created_at AS createdAt, m.name AS mallName';

async function mallExists(id) {
  const [rows] = await db.execute('SELECT id FROM malls WHERE id = ?', [id]);
  return Boolean(rows[0]);
}

function mapEvent(row) {
  return { ...row, eventDate: sqlDate(row.eventDate), createdAt: isoStamp(row.createdAt) };
}

router.get('/summary', async (req, res, next) => {
  try {
    const rawSource = String(req.query.source || 'all').toLowerCase();
    const sourceFilter = rawSource === 'real' || rawSource === 'synthetic' ? rawSource : 'all';
    const sourceSql = sourceFilter === 'all' ? '' : ` AND data_source = '${sourceFilter}'`;
    const sourceWhere = sourceFilter === 'all' ? '' : ` WHERE data_source = '${sourceFilter}'`;

    const [[users]] = await db.execute('SELECT COUNT(*) totalUsers FROM users');
    const [[malls]] = await db.execute('SELECT COUNT(*) totalMalls FROM malls');
    const [[today]] = await db.execute(
      `SELECT COUNT(*) interactionsToday FROM interaction_logs WHERE DATE(created_at) = CURDATE()${sourceSql}`
    );
    const [[recent]] = await db.execute(`SELECT
      SUM(created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)) interactions1h,
      SUM(created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)) interactions2h
      FROM interaction_logs
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 2 HOUR)${sourceSql}`);
    const [[sourceBreakdown]] = await db.execute(`SELECT
      SUM(data_source = 'real') realTotal,
      SUM(data_source = 'synthetic') syntheticTotal,
      SUM(data_source = 'real' AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)) real1h,
      SUM(data_source = 'synthetic' AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)) synthetic1h
      FROM interaction_logs`);
    const [[unread]] = await db.execute('SELECT COUNT(*) unreadNotifications FROM notifications WHERE is_read = 0');
    const [[active]] = await db.execute(
      `SELECT COUNT(*) activeTrips FROM trip_plans WHERE status IN ('PLANNING', 'NAVIGATING')${sourceSql}`
    );
    const [tripToday] = await db.execute(`SELECT
      SUM(DATE(planned_at) = CURDATE()) plannedToday,
      SUM(DATE(navigation_at) = CURDATE()) navigatingToday,
      SUM(DATE(arrived_at) = CURDATE()) arrivedToday,
      SUM(DATE(cancelled_at) = CURDATE()) cancelledToday
      FROM trip_plans${sourceWhere}`);
    const [mixRows] = await db.execute(`SELECT interaction_type, COUNT(*) count
      FROM interaction_logs WHERE DATE(created_at) = CURDATE()${sourceSql} GROUP BY interaction_type`);
    const [funnelRows] = await db.execute(`SELECT
      SUM(interaction_type = 'search') searches,
      SUM(interaction_type = 'view') views,
      SUM(interaction_type = 'favourite') favourites,
      SUM(interaction_type = 'planning') planning,
      SUM(interaction_type = 'navigation') navigationRequests,
      SUM(interaction_type = 'arrival') arrivals
      FROM interaction_logs WHERE DATE(created_at) = CURDATE()${sourceSql}`);
    const [catalog] = await db.execute('SELECT id, name FROM malls ORDER BY name');
    const context = await loadDemandContext();
    const demandRanking = catalog.map((mall) => analyticsForMall(context, mall))
      .sort((left, right) => (right.demand.score - left.demand.score) || (right.forecast.score - left.forecast.score));
    const highDemandMalls = demandRanking.filter((mall) => ['high', 'very_high'].includes(mall.demand.level)).length;
    const [events] = await db.execute(
      `SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id WHERE e.event_date = CURDATE() ORDER BY m.name`
    );
    res.json({
      window: '1 hour',
      dataSourceFilter: sourceFilter,
      dataSourceBreakdown: {
        realTotal: Number(sourceBreakdown?.realTotal) || 0,
        syntheticTotal: Number(sourceBreakdown?.syntheticTotal) || 0,
        real1h: Number(sourceBreakdown?.real1h) || 0,
        synthetic1h: Number(sourceBreakdown?.synthetic1h) || 0
      },
      disclaimer: 'Crowding-risk estimate from unique app users, time decay, and trip pressure. Not live occupancy or empty bays.',
      kpis: {
        totalUsers: Number(users.totalUsers) || 0,
        totalMalls: Number(malls.totalMalls) || 0,
        interactionsToday: Number(today.interactionsToday) || 0,
        interactions1h: Number(recent.interactions1h) || 0,
        interactions2h: Number(recent.interactions2h) || 0,
        highDemandMalls,
        activeTrips: Number(active.activeTrips) || 0,
        plannedToday: Number(tripToday[0]?.plannedToday) || 0,
        navigatingToday: Number(tripToday[0]?.navigatingToday) || 0,
        arrivedToday: Number(tripToday[0]?.arrivedToday) || 0,
        cancelledToday: Number(tripToday[0]?.cancelledToday) || 0,
        unreadNotifications: Number(unread.unreadNotifications) || 0
      },
      interactionMixToday: mixFromRows(mixRows),
      funnel: funnelFromRow(funnelRows[0] || {}),
      demandRanking: demandRanking.slice(0, 8).map((mall) => ({
        id: mall.id,
        name: mall.name,
        score: mall.demand.score,
        level: mall.demand.level,
        label: mall.demand.label,
        interestScore: mall.demand.interestScore,
        tripPressure: mall.demand.tripPressure,
        decision: mall.demand.decision,
        forecast: mall.forecast,
        confidence: mall.confidence
      })),
      todayEvents: events.map(mapEvent)
    });
  } catch (error) { next(error); }
});

router.get('/analytics', async (_req, res, next) => {
  try {
    const [malls] = await db.execute('SELECT id, name, city, status FROM malls ORDER BY name');
    const [summary] = await db.execute(`SELECT m.id, COUNT(l.id) interactions,
      SUM(l.interaction_type = 'navigation') navigation_requests, MAX(l.created_at) last_activity
      FROM malls m LEFT JOIN interaction_logs l ON l.mall_id = m.id AND l.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      GROUP BY m.id`);
    const activity = new Map(summary.map((row) => [Number(row.id), row]));
    const context = await loadDemandContext();
    const rows = malls.map((mall) => {
      const item = analyticsForMall(context, mall);
      const week = activity.get(Number(mall.id)) || {};
      return {
        ...item,
        city: mall.city,
        status: mall.status || 'active',
        interactions7d: Number(week.interactions) || 0,
        navigationRequests7d: Number(week.navigation_requests) || 0,
        lastActivity: isoStamp(week.last_activity)
      };
    }).sort((left, right) => (right.demand.score - left.demand.score) || (right.forecast.score - left.forecast.score));
    const [hourly] = await db.execute(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00') AS hourBucket,
      LEAST(100, GREATEST(0, ROUND(
        SUM(CASE interaction_type
          WHEN 'search' THEN 2 WHEN 'view' THEN 3 WHEN 'navigation' THEN 7 WHEN 'favourite' THEN 1
          ELSE 0 END)))) AS score
      FROM interaction_logs
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
      GROUP BY hourBucket
      ORDER BY hourBucket`);
    const [daily] = await db.execute(`SELECT DATE(created_at) AS day,
      LEAST(100, GREATEST(0, ROUND(
        SUM(CASE interaction_type
          WHEN 'search' THEN 2 WHEN 'view' THEN 3 WHEN 'navigation' THEN 7 WHEN 'favourite' THEN 1
          ELSE 0 END) / GREATEST(1, COUNT(DISTINCT mall_id))))) AS score
      FROM interaction_logs
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
      GROUP BY DATE(created_at)
      ORDER BY day`);
    const topDemand = rows.filter((mall) => mall.status !== 'inactive').slice(0, 8).map((mall) => ({
      id: mall.id,
      name: mall.name,
      score: mall.demand.score,
      level: mall.demand.level,
      label: mall.demand.label
    }));
    res.json({
      window: '1 hour',
      forecastHorizon: '1 hour',
      disclaimer: 'Crowding-risk estimate from unique app users, time decay, and trip pressure. Not live occupancy or empty bays. Charts use weighted interest signals (not a live bay count).',
      malls: rows,
      pdiTrend24h: hourly.map((row) => ({
        day: row.hourBucket,
        count: Number(row.score) || 0,
        score: Number(row.score) || 0
      })),
      pdiTrend7d: daily.map((row) => ({
        day: sqlDate(row.day),
        count: Number(row.score) || 0,
        score: Number(row.score) || 0
      })),
      topDemand
    });
  } catch (error) { next(error); }
});

router.get('/analytics/:id', async (req, res, next) => {
  try {
    const [malls] = await db.execute(`SELECT ${MALL_FIELDS} FROM malls WHERE id = ?`, [req.params.id]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found.' });
    const [parking] = await db.execute(`SELECT ${PARKING_FIELDS} FROM parking_facilities WHERE mall_id = ?`, [req.params.id]);
    const context = await loadDemandContext();
    const item = analyticsForMall(context, malls[0]);
    const demand = snapshotForMall(context, malls[0].id, 1);
    const [recent] = await db.execute(`SELECT l.id, l.interaction_type AS type, l.created_at AS createdAt, u.name AS userName
      FROM interaction_logs l LEFT JOIN users u ON u.id = l.user_id
      WHERE l.mall_id = ? ORDER BY l.created_at DESC LIMIT 20`, [req.params.id]);
    const [[trips]] = await db.execute(`SELECT
      SUM(status = 'PLANNING') planning,
      SUM(status = 'NAVIGATING') navigating,
      SUM(status = 'ARRIVED') arrived,
      SUM(status = 'CANCELLED') cancelled,
      SUM(status IN ('PLANNING', 'NAVIGATING')) active
      FROM trip_plans WHERE mall_id = ?`, [req.params.id]);
    const [pdiHours] = await db.execute(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:00') AS hourBucket,
      LEAST(100, GREATEST(0, ROUND(
        SUM(CASE interaction_type
          WHEN 'search' THEN 2 WHEN 'view' THEN 3 WHEN 'navigation' THEN 7 WHEN 'favourite' THEN 1
          ELSE 0 END)))) AS score
      FROM interaction_logs
      WHERE mall_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
      GROUP BY hourBucket
      ORDER BY hourBucket`, [req.params.id]);
    res.json({
      mall: { ...malls[0], createdAt: isoStamp(malls[0].createdAt) },
      parking,
      demand,
      forecast: item.forecast,
      funnel: item.funnel,
      confidence: item.confidence,
      decision: demand.decision,
      recommendation: demand.decision?.text || recommendationText(demand, demand.forecast),
      recentActivity: recent.map((row) => ({ ...row, createdAt: isoStamp(row.createdAt), userName: row.userName || 'Anonymous signal' })),
      tripActivity: {
        planning: Number(trips.planning) || 0,
        navigating: Number(trips.navigating) || 0,
        arrived: Number(trips.arrived) || 0,
        cancelled: Number(trips.cancelled) || 0,
        active: Number(trips.active) || 0
      },
      pdiTrend24h: pdiHours.map((row) => ({
        day: row.hourBucket,
        count: Number(row.score) || 0,
        score: Number(row.score) || 0
      }))
    });
  } catch (error) { next(error); }
});

router.get('/interactions', async (req, res, next) => {
  try {
    const days = Number(req.query.days) === 30 ? 30 : 7;
    const [byType] = await db.execute(`SELECT interaction_type, COUNT(*) count
      FROM interaction_logs WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      GROUP BY interaction_type`, [days]);
    const [trend] = await db.execute(`SELECT DATE(created_at) day,
      COUNT(*) count,
      SUM(interaction_type = 'search') search,
      SUM(interaction_type = 'view') view,
      SUM(interaction_type = 'favourite') favourite,
      SUM(interaction_type = 'planning') planning,
      SUM(interaction_type = 'navigation') navigation,
      SUM(interaction_type = 'arrival') arrival
      FROM interaction_logs WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      GROUP BY DATE(created_at) ORDER BY day`, [days]);
    const topFor = async (type) => {
      const [rows] = await db.execute(`SELECT m.id, m.name, COUNT(*) count
        FROM interaction_logs l JOIN malls m ON m.id = l.mall_id
        WHERE l.interaction_type = ? AND l.created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
        GROUP BY m.id, m.name ORDER BY count DESC, m.name LIMIT 8`, [type, days]);
      return rows.map((row) => ({ id: row.id, name: row.name, count: Number(row.count) || 0 }));
    };
    res.json({
      days,
      byType: mixFromRows(byType),
      trend: trend.map((row) => ({
        day: sqlDate(row.day),
        count: Number(row.count) || 0,
        search: Number(row.search) || 0,
        view: Number(row.view) || 0,
        favourite: Number(row.favourite) || 0,
        planning: Number(row.planning) || 0,
        navigation: Number(row.navigation) || 0,
        arrival: Number(row.arrival) || 0
      })),
      topMalls: {
        searched: await topFor('search'),
        viewed: await topFor('view'),
        navigated: await topFor('navigation'),
        favourited: await topFor('favourite')
      }
    });
  } catch (error) { next(error); }
});

router.get('/trips', async (_req, res, next) => {
  try {
    const [allRows] = await db.execute('SELECT status, COUNT(*) count FROM trip_plans GROUP BY status');
    const [todayRows] = await db.execute(`SELECT status, COUNT(*) count FROM trip_plans
      WHERE DATE(created_at) = CURDATE() GROUP BY status`);
    const allTime = { PLANNING: 0, NAVIGATING: 0, ARRIVED: 0, CANCELLED: 0 };
    const today = { ...allTime };
    for (const row of allRows) allTime[row.status] = Number(row.count) || 0;
    for (const row of todayRows) today[row.status] = Number(row.count) || 0;
    const [byMall] = await db.execute(`SELECT m.id, m.name,
      SUM(t.status = 'PLANNING') planning,
      SUM(t.status = 'NAVIGATING') navigating,
      SUM(t.status = 'ARRIVED') arrived,
      SUM(t.status = 'CANCELLED') cancelled,
      COUNT(*) total
      FROM trip_plans t JOIN malls m ON m.id = t.mall_id
      GROUP BY m.id, m.name ORDER BY total DESC, m.name LIMIT 12`);
    res.json({
      today,
      allTime,
      active: allTime.PLANNING + allTime.NAVIGATING,
      rates: tripRates(allTime),
      byMall: byMall.map((row) => ({
        id: row.id,
        name: row.name,
        planning: Number(row.planning) || 0,
        navigating: Number(row.navigating) || 0,
        arrived: Number(row.arrived) || 0,
        cancelled: Number(row.cancelled) || 0,
        total: Number(row.total) || 0
      }))
    });
  } catch (error) { next(error); }
});

router.get('/users', async (req, res, next) => {
  try {
    const query = `%${String(req.query.q || '').trim()}%`;
    const [rows] = await db.execute(`SELECT u.id, u.name, u.email, u.role, u.created_at AS createdAt,
      (SELECT COUNT(*) FROM interaction_logs l WHERE l.user_id = u.id) interactions,
      (SELECT COUNT(*) FROM trip_plans t WHERE t.user_id = u.id) trips,
      (SELECT MAX(l.created_at) FROM interaction_logs l WHERE l.user_id = u.id) lastActivity
      FROM users u
      WHERE u.name LIKE ? OR u.email LIKE ?
      ORDER BY u.created_at DESC`, [query, query]);
    res.json({
      users: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        createdAt: isoStamp(row.createdAt),
        interactions: Number(row.interactions) || 0,
        trips: Number(row.trips) || 0,
        lastActivity: isoStamp(row.lastActivity)
      }))
    });
  } catch (error) { next(error); }
});

router.patch('/users/:id', async (req, res, next) => {
  try {
    const role = normalizeRole(req.body.role);
    if (!role) return res.status(400).json({ message: 'Role must be driver or admin.' });
    const [existing] = await db.execute('SELECT id, role FROM users WHERE id = ?', [req.params.id]);
    if (!existing[0]) return res.status(404).json({ message: 'Account not found.' });
    if (existing[0].role === 'admin' && role === 'driver') {
      const [[{ admins }]] = await db.execute("SELECT COUNT(*) admins FROM users WHERE role = 'admin'");
      if (Number(admins) <= 1) return res.status(400).json({ message: 'Keep at least one administrator account.' });
      if (Number(req.params.id) === Number(req.user.id)) {
        return res.status(400).json({ message: 'You cannot remove your own administrator role.' });
      }
    }
    await db.execute('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    const [rows] = await db.execute('SELECT id, name, email, role, created_at AS createdAt FROM users WHERE id = ?', [req.params.id]);
    res.json({ user: { ...rows[0], createdAt: isoStamp(rows[0].createdAt) } });
  } catch (error) { next(error); }
});

router.get('/malls', async (_req, res, next) => {
  try {
    const [rows] = await db.execute(`SELECT m.id, m.name, m.address, m.city, m.opening_hours AS openingHours,
      m.description, m.latitude, m.longitude, m.status, m.created_at AS createdAt, COUNT(p.id) parkingCount
      FROM malls m LEFT JOIN parking_facilities p ON p.mall_id = m.id
      GROUP BY m.id ORDER BY m.status ASC, m.name`);
    res.json({ malls: rows.map((row) => ({
      ...row,
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      createdAt: isoStamp(row.createdAt),
      parkingCount: Number(row.parkingCount) || 0,
      status: row.status || 'active'
    })) });
  } catch (error) { next(error); }
});

router.post('/malls', async (req, res, next) => {
  try {
    const parsed = validateMallBody(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { name, address, city, openingHours, description, latitude, longitude, status } = parsed.value;
    const [result] = await db.execute(
      'INSERT INTO malls (name, address, city, opening_hours, description, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [name, address, city, openingHours ?? null, description ?? null, latitude ?? null, longitude ?? null, status || 'active']
    );
    const [rows] = await db.execute(`SELECT ${MALL_FIELDS} FROM malls WHERE id = ?`, [result.insertId]);
    res.status(201).json({
      mall: {
        ...rows[0],
        latitude: rows[0].latitude == null ? null : Number(rows[0].latitude),
        longitude: rows[0].longitude == null ? null : Number(rows[0].longitude),
        createdAt: isoStamp(rows[0].createdAt)
      }
    });
  } catch (error) { next(error); }
});

router.patch('/malls/:id', async (req, res, next) => {
  try {
    if (!(await mallExists(req.params.id))) return res.status(404).json({ message: 'Mall not found.' });
    const parsed = validateMallBody(req.body, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const next = parsed.value;
    const [current] = await db.execute(`SELECT ${MALL_FIELDS} FROM malls WHERE id = ?`, [req.params.id]);
    await db.execute(
      'UPDATE malls SET name = ?, address = ?, city = ?, opening_hours = ?, description = ?, latitude = ?, longitude = ?, status = ? WHERE id = ?',
      [
        next.name ?? current[0].name,
        next.address ?? current[0].address,
        next.city ?? current[0].city,
        next.openingHours !== undefined ? next.openingHours : current[0].openingHours,
        next.description !== undefined ? next.description : current[0].description,
        next.latitude !== undefined ? next.latitude : current[0].latitude,
        next.longitude !== undefined ? next.longitude : current[0].longitude,
        next.status ?? current[0].status ?? 'active',
        req.params.id
      ]
    );
    const [rows] = await db.execute(`SELECT ${MALL_FIELDS} FROM malls WHERE id = ?`, [req.params.id]);
    res.json({
      mall: {
        ...rows[0],
        latitude: rows[0].latitude == null ? null : Number(rows[0].latitude),
        longitude: rows[0].longitude == null ? null : Number(rows[0].longitude),
        createdAt: isoStamp(rows[0].createdAt)
      }
    });
  } catch (error) { next(error); }
});

router.get('/parking', async (req, res, next) => {
  try {
    const mallId = Number(req.query.mallId);
    const sql = mallId
      ? `SELECT ${PARKING_JOIN_FIELDS} FROM parking_facilities p JOIN malls m ON m.id = p.mall_id WHERE p.mall_id = ? ORDER BY p.name`
      : `SELECT ${PARKING_JOIN_FIELDS} FROM parking_facilities p JOIN malls m ON m.id = p.mall_id ORDER BY m.name, p.name`;
    const [rows] = mallId ? await db.execute(sql, [mallId]) : await db.execute(sql);
    res.json({ parking: rows });
  } catch (error) { next(error); }
});

router.post('/parking', async (req, res, next) => {
  try {
    const parsed = validateParkingBody(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { mallId, name, totalBays, rateDescription, operatingHours, layoutDescription } = parsed.value;
    if (!(await mallExists(mallId))) return res.status(404).json({ message: 'Mall not found.' });
    const status = parsed.value.status || 'active';
    const [result] = await db.execute(
      'INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours, layout_description, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [mallId, name, totalBays ?? null, rateDescription ?? null, operatingHours ?? null, layoutDescription ?? null, status]
    );
    const [rows] = await db.execute(
      `SELECT ${PARKING_JOIN_FIELDS} FROM parking_facilities p JOIN malls m ON m.id = p.mall_id WHERE p.id = ?`,
      [result.insertId]
    );
    res.status(201).json({ parking: rows[0] });
  } catch (error) { next(error); }
});

router.patch('/parking/:id', async (req, res, next) => {
  try {
    const [current] = await db.execute(`SELECT ${PARKING_FIELDS} FROM parking_facilities WHERE id = ?`, [req.params.id]);
    if (!current[0]) return res.status(404).json({ message: 'Parking facility not found.' });
    const parsed = validateParkingBody(req.body, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const next = parsed.value;
    if (next.mallId && !(await mallExists(next.mallId))) return res.status(404).json({ message: 'Mall not found.' });
    await db.execute(
      'UPDATE parking_facilities SET mall_id = ?, name = ?, total_bays = ?, rate_description = ?, operating_hours = ?, layout_description = ?, status = ? WHERE id = ?',
      [
        next.mallId ?? current[0].mallId,
        next.name ?? current[0].name,
        next.totalBays !== undefined ? next.totalBays : current[0].totalBays,
        next.rateDescription !== undefined ? next.rateDescription : current[0].rateDescription,
        next.operatingHours !== undefined ? next.operatingHours : current[0].operatingHours,
        next.layoutDescription !== undefined ? next.layoutDescription : current[0].layoutDescription,
        next.status ?? current[0].status ?? 'active',
        req.params.id
      ]
    );
    const [rows] = await db.execute(
      `SELECT ${PARKING_JOIN_FIELDS} FROM parking_facilities p JOIN malls m ON m.id = p.mall_id WHERE p.id = ?`,
      [req.params.id]
    );
    res.json({ parking: rows[0] });
  } catch (error) { next(error); }
});

router.get('/events', async (req, res, next) => {
  try {
    const upcoming = String(req.query.upcoming || '') === '1';
    const sql = upcoming
      ? `SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id WHERE e.event_date >= CURDATE() ORDER BY e.event_date, m.name`
      : `SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id ORDER BY e.event_date DESC, m.name`;
    const [rows] = await db.execute(sql);
    res.json({ events: rows.map(mapEvent) });
  } catch (error) { next(error); }
});

router.post('/events', async (req, res, next) => {
  try {
    const source = String(req.body.sourceUrl || '').trim();
    if (source && (source.length > 500 || !URL.canParse(source) || new URL(source).protocol !== 'https:'))
      return res.status(400).json({ message: 'Use an HTTPS event source.' });
    const parsed = validateEventBody(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { mallId, title, eventDate } = parsed.value;
    if (!(await mallExists(mallId))) return res.status(404).json({ message: 'Mall not found.' });
    const [result] = await db.execute(
      'INSERT INTO mall_events (mall_id, title, event_date, source_url) VALUES (?, ?, ?, ?)',
      [mallId, title, eventDate, source || null]
    );
    const [rows] = await db.execute(
      `SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id WHERE e.id = ?`,
      [result.insertId]
    );
    res.status(201).json({ event: mapEvent(rows[0]) });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'That mall already has this event on that date.' });
    next(error);
  }
});

router.patch('/events/:id', async (req, res, next) => {
  try {
    const [current] = await db.execute(`SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id WHERE e.id = ?`, [req.params.id]);
    if (!current[0]) return res.status(404).json({ message: 'Event not found.' });
    const source = String(req.body.sourceUrl || '').trim();
    if (source && (source.length > 500 || !URL.canParse(source) || new URL(source).protocol !== 'https:'))
      return res.status(400).json({ message: 'Use an HTTPS event source.' });
    const parsed = validateEventBody(req.body, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const next = parsed.value;
    if (next.mallId && !(await mallExists(next.mallId))) return res.status(404).json({ message: 'Mall not found.' });
    await db.execute(
      'UPDATE mall_events SET source_url = ?, mall_id = ?, title = ?, event_date = ? WHERE id = ?',
      [
        source || null, next.mallId ?? current[0].mallId,
        next.title ?? current[0].title,
        next.eventDate ?? sqlDate(current[0].eventDate),
        req.params.id
      ]
    );
    const [rows] = await db.execute(
      `SELECT ${EVENT_FIELDS} FROM mall_events e JOIN malls m ON m.id = e.mall_id WHERE e.id = ?`,
      [req.params.id]
    );
    res.json({ event: mapEvent(rows[0]) });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'That mall already has this event on that date.' });
    next(error);
  }
});

router.delete('/events/:id', async (req, res, next) => {
  try {
    const [result] = await db.execute('DELETE FROM mall_events WHERE id = ?', [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: 'Event not found.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
