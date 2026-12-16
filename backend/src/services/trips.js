import { db } from '../config/db.js';

const TRIP_SELECT = `SELECT t.id, t.user_id AS userId, t.mall_id AS mallId, t.status,
  t.planned_at AS plannedAt, t.navigation_at AS navigationAt, t.arrived_at AS arrivedAt,
  t.cancelled_at AS cancelledAt, m.name AS mallName, m.city, m.address
  FROM trip_plans t JOIN malls m ON m.id = t.mall_id`;

const VALID_TRANSITIONS = {
  PLANNING: new Set(['NAVIGATING', 'CANCELLED']),
  NAVIGATING: new Set(['ARRIVED', 'CANCELLED']),
  ARRIVED: new Set(),
  CANCELLED: new Set()
};

export function canTransitionTrip(fromStatus, toStatus) {
  if (!fromStatus || !toStatus) return false;
  if (fromStatus === toStatus) return false;
  return Boolean(VALID_TRANSITIONS[fromStatus]?.has(toStatus));
}

export async function findActiveTrip(userId, conn = db) {
  const [rows] = await conn.execute(
    `${TRIP_SELECT} WHERE t.user_id = ? AND t.status IN ('PLANNING', 'NAVIGATING') ORDER BY t.planned_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

export async function findTripForUser(tripId, userId, conn = db) {
  const [rows] = await conn.execute(`${TRIP_SELECT} WHERE t.id = ? AND t.user_id = ?`, [tripId, userId]);
  return rows[0] || null;
}

export async function listTripsForUser(userId, { limit = 20, status = null } = {}) {
  const size = Math.min(50, Math.max(1, Number(limit) || 20));
  if (status) {
    const [rows] = await db.execute(
      `${TRIP_SELECT} WHERE t.user_id = ? AND t.status = ? ORDER BY t.planned_at DESC LIMIT ${size}`,
      [userId, status]
    );
    return rows;
  }
  const [rows] = await db.execute(
    `${TRIP_SELECT} WHERE t.user_id = ? ORDER BY t.planned_at DESC LIMIT ${size}`,
    [userId]
  );
  return rows;
}

export async function logBehaviour(userId, mallId, type, conn = db) {
  await conn.execute('INSERT INTO interaction_logs (user_id, mall_id, interaction_type) VALUES (?, ?, ?)', [userId || null, mallId, type]);
}

export async function cancelTripRecord(trip, conn = db) {
  if (!canTransitionTrip(trip.status, 'CANCELLED')) throw new Error('Invalid cancellation');
  await conn.execute("UPDATE trip_plans SET status = 'CANCELLED', cancelled_at = CURRENT_TIMESTAMP WHERE id = ?", [trip.id]);
  await logBehaviour(trip.userId, trip.mallId, 'trip_cancelled', conn);
}

/**
 * Run a trip mutation inside a transaction while locking the user row so concurrent
 * requests for the same user serialize safely without duplicate active trips.
 */
export async function withUserTripTransaction(userId, work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}
