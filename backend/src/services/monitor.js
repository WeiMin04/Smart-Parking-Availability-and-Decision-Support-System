import { db } from '../config/db.js';
import { cancelTripRecord, findActiveTrip, withUserTripTransaction } from './trips.js';
import { loadDemandContext, snapshotForMall } from './demand.js';
import { distanceKm } from './places.js';
import { rateCoverageSummary } from './parkingRates.js';

// A trip and trigger identify one in-app delivery. Serialize against trip transitions.
export async function deliver(conn, trip, kind, message) {
  const key = 'trip:' + trip.id + ':' + kind;
  // Cool down related risk messages while allowing independent safety and event notices.
  if (kind === 'risk' || kind === 'forecast') {
    const [recent] = await conn.execute(
      'SELECT id FROM notifications WHERE user_id = ? AND trigger_key IN (?, ?) AND created_at > NOW() - INTERVAL 30 MINUTE',
      [trip.userId, 'trip:' + trip.id + ':risk', 'trip:' + trip.id + ':forecast']);
    if (recent.length) return null;
  }
  try {
    const [result] = await conn.execute(
      'INSERT INTO notifications (user_id, mall_id, message, trigger_key) VALUES (?, ?, ?, ?)',
      [trip.userId, trip.mallId, message, key]);
    return { id: result.insertId, mallId: Number(trip.mallId), message, isRead: false };
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    return null;
  }
}

export function notifyActive(trip, kind, message) {
  return withUserTripTransaction(trip.userId, async conn => {
    const active = await findActiveTrip(trip.userId, conn);
    return active?.id === trip.id ? deliver(conn, active, kind, message) : null;
  });
}

function coordinates(row) {
  return row.latitude == null || row.longitude == null ? null :
    { latitude: Number(row.latitude), longitude: Number(row.longitude) };
}

export async function evaluateTrips() {
  const [trips] = await db.execute(`SELECT t.id, t.user_id, m.name, m.status, m.latitude, m.longitude,
    COALESCE(t.navigation_at, t.planned_at) < NOW() - INTERVAL 6 HOUR stale
    FROM trip_plans t JOIN malls m ON t.mall_id = m.id
    WHERE t.status IN ('PLANNING','NAVIGATING') AND t.data_source = 'real'`);
  if (!trips.length) return;
  const context = await loadDemandContext();
  const [lots] = await db.execute("SELECT id, name, latitude, longitude FROM malls WHERE status = 'active'");
  const candidates = lots.map(lot => ({ ...lot, demand: snapshotForMall(context, lot.id) }));
  for (const row of trips) {
    try {
      await withUserTripTransaction(row.user_id, async conn => {
        const trip = await findActiveTrip(row.user_id, conn);
        if (trip?.id !== row.id) return;
        if (row.stale && +(trip.navigationAt || trip.plannedAt) < Date.now() - 21600000)
          return cancelTripRecord(trip, conn);
        if (row.status !== 'active') return deliver(conn, trip, 'inactive', row.name + ' is no longer active. Choose another car park.');
        const current = snapshotForMall(context, trip.mallId);
        const high = current.score >= 60;
        const [[state]] = await conn.execute('SELECT last_level FROM trip_plans WHERE id = ?', [trip.id]);
        if (high && (!state.last_level || !['high', 'very_high'].includes(state.last_level)))
          await deliver(conn, trip, 'risk', row.name + ' now has high estimated crowding risk.');
        if (high) {
          const better = candidates.filter(c => c.demand.score != null && c.demand.score <= current.score - 25
            && ['medium', 'high'].includes(c.demand.evidence)
            && (distanceKm(coordinates(row), coordinates(c)) ?? Infinity) <= 2)
            .sort((a, b) => a.demand.score - b.demand.score)[0];
          if (better) await deliver(conn, trip, 'alternative', better.name + ' nearby has lower estimated crowding risk than ' + row.name + '.');
        }
        if (current.verifiedEvent) await deliver(conn, trip, 'event', row.name + ' has a scheduled event near your planned visit: ' + current.verifiedEvent);
        await conn.execute('UPDATE trip_plans SET last_level = ? WHERE id = ?', [current.level, trip.id]);
      });
    } catch {
      console.error(JSON.stringify({ event: 'trip_monitor_failed', retry: 'next_tick' }));
    }
  }
}

export async function auditData() {
  const coverage = await rateCoverageSummary();
  const [[issues]] = await db.execute(`SELECT
    (SELECT COUNT(*) FROM parking_rates WHERE is_active = 1 AND
      (last_verified_at IS NULL OR last_verified_at < CURDATE() - INTERVAL 90 DAY)) staleRates,
    (SELECT COUNT(*) FROM mall_events WHERE event_date < CURDATE()) expiredEvents`);
  return { ...coverage, ...issues };
}

export function startMonitor() {
  let running = false;
  let checked = 0;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await evaluateTrips();
      if (Date.now() - checked >= 86400000) {
        console.log(JSON.stringify({ event: 'catalogue_audit', ...await auditData() }));
        checked = Date.now();
      }
    } catch {
      console.error(JSON.stringify({ event: 'monitor_failed', retry: 'next_tick' }));
    } finally {
      running = false;
    }
  }
  void tick();
  setInterval(tick, 300000).unref();
}
