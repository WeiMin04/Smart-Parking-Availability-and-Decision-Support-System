import { db } from '../config/db.js';
import { findActiveTrip } from './trips.js';

export function parkingRiskMessage({ mallName, eventTitle, plannedTrip = false, demandLevel = '' }) {
  const eventLine = eventTitle
    ? `${mallName} has “${eventTitle}” today. Parking may be harder to find than usual.`
    : `${mallName} is seeing higher parking interest today. Parking may be harder to find.`;
  if (plannedTrip) return `Your planned trip may be affected. ${eventLine}`;
  if (['high', 'very_high'].includes(demandLevel)) {
    const band = demandLevel === 'very_high' ? 'VERY HIGH' : 'HIGH';
    return `${eventLine} Estimated parking demand is already ${band}.`;
  }
  return eventLine;
}

export async function eventsTodayByMallId() {
  const [rows] = await db.execute(
    'SELECT mall_id AS mallId, title FROM mall_events WHERE event_date = CURDATE() ORDER BY id'
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.mallId)) map.set(Number(row.mallId), row.title);
  }
  return map;
}

export async function eventTodayForMall(mallId) {
  const [rows] = await db.execute(
    'SELECT title FROM mall_events WHERE mall_id = ? AND event_date = CURDATE() ORDER BY id LIMIT 1',
    [mallId]
  );
  return rows[0]?.title || null;
}

export async function syncEventNotifications(userId) {
  if (!userId) return [];
  const eventByMall = await eventsTodayByMallId();
  if (!eventByMall.size) return [];

  const [saved] = await db.execute('SELECT mall_id FROM saved_malls WHERE user_id = ?', [userId]);
  const [recent] = await db.execute(
    `SELECT DISTINCT mall_id FROM interaction_logs
     WHERE user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
    [userId]
  );
  const active = await findActiveTrip(userId);
  const interested = new Set([
    ...saved.map((row) => Number(row.mall_id)),
    ...recent.map((row) => Number(row.mall_id)),
    ...(active ? [Number(active.mallId)] : [])
  ]);

  const mallIds = interested.size
    ? [...interested].filter((id) => eventByMall.has(id))
    : [...eventByMall.keys()].slice(0, 3);

  const created = [];
  for (const mallId of mallIds) {
    const title = eventByMall.get(mallId);
    const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
    const mallName = malls[0]?.name;
    if (!mallName || !title) continue;
    const plannedTrip = Boolean(active && Number(active.mallId) === Number(mallId));
    const message = parkingRiskMessage({ mallName, eventTitle: title, plannedTrip });
    const [existing] = await db.execute(
      `SELECT id FROM notifications
       WHERE user_id = ? AND mall_id = ? AND created_at >= CURDATE() AND message LIKE ? LIMIT 1`,
      [userId, mallId, `%${title}%`]
    );
    if (existing.length) continue;
    const [result] = await db.execute(
      'INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)',
      [userId, mallId, message]
    );
    created.push({ id: result.insertId, mallId: Number(mallId), message, isRead: false });
  }
  return created;
}
