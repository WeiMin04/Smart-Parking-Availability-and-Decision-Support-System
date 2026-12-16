import { isDemoMode } from '../config/dataPolicy.js';
import { notifyActive } from './monitor.js';
import { db } from '../config/db.js';
import { findActiveTrip } from './trips.js';

export function parkingRiskMessage({ mallName, eventTitle, plannedTrip = false, demandLevel = '' }) {
  const eventLine = eventTitle
    ? `${mallName}: “${eventTitle}” today — parking may be tighter (estimate).`
    : `${mallName}: higher parking interest today (estimate).`;
  if (plannedTrip) return `Planned trip alert. ${eventLine}`;
  if (['high', 'very_high'].includes(demandLevel)) {
    const band = demandLevel === 'very_high' ? 'very high' : 'high';
    return `${eventLine} Crowding risk is already ${band}.`;
  }
  return eventLine;
}

export async function eventsTodayByMallId() {
  const [rows] = await db.execute(
    'SELECT mall_id AS mallId, title, description FROM mall_events WHERE event_date = CURDATE() AND (source_url IS NOT NULL OR ?) ORDER BY id', [isDemoMode()]
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.mallId)) {
      map.set(Number(row.mallId), { title: row.title, description: row.description || null });
    }
  }
  return map;
}

export async function eventTodayForMall(mallId) {
  const [rows] = await db.execute(
    'SELECT title, description FROM mall_events WHERE mall_id = ? AND event_date = CURDATE() AND (source_url IS NOT NULL OR ?) ORDER BY id LIMIT 1',
    [mallId, isDemoMode()]
  );
  if (!rows[0]) return null;
  return { title: rows[0].title, description: rows[0].description || null };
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
    const event = eventByMall.get(mallId);
    const title = event?.title;
    const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
    const mallName = malls[0]?.name;
    if (!mallName || !title) continue;
    const plannedTrip = Boolean(active && Number(active.mallId) === Number(mallId));
    const message = parkingRiskMessage({ mallName, eventTitle: title, plannedTrip });
    if (plannedTrip) {
      const alert = await notifyActive(active, 'event', message);
      if (alert) created.push(alert);
      continue;
    }
    const [result] = await db.execute(
      "INSERT INTO notifications (user_id, mall_id, message, trigger_key) VALUES (?, ?, ?, CONCAT('event:', ?, ':', CURDATE())) ON DUPLICATE KEY UPDATE id = id",
      [userId, mallId, message, mallId]
    );
    if (!result.insertId) continue;
    created.push({ id: result.insertId, mallId: Number(mallId), message, isRead: false });
  }
  return created;
}
