import bcrypt from 'bcryptjs';
import { db } from './db.js';
import { mallCatalog } from './mallCatalog.js';
import { mallEventCatalog } from './mallEvents.js';

export async function ensureAdminUser() {
  const email = (process.env.ADMIN_EMAIL || 'admin@parkwise.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'ParkwiseAdmin1';
  const passwordHash = await bcrypt.hash(password, 12);
  const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
  if (existing[0]) {
    await db.execute("UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?", [passwordHash, existing[0].id]);
    return { created: false, email, password };
  }
  await db.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    ['Parkwise Admin', email, passwordHash, 'admin']
  );
  return { created: true, email, password };
}

export async function ensureMallCatalog() {
  const catalogNames = mallCatalog.map((mall) => mall.name);
  for (const mall of mallCatalog) {
    const [existing] = await db.execute('SELECT id FROM malls WHERE name = ?', [mall.name]);
    let mallId = existing[0]?.id;
    if (!mallId) {
      const [result] = await db.execute(
        'INSERT INTO malls (name, address, city, opening_hours, description, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [mall.name, mall.address, mall.city, mall.openingHours, mall.description, mall.latitude, mall.longitude]
      );
      mallId = result.insertId;
    } else {
      await db.execute(
        'UPDATE malls SET address = ?, city = ?, opening_hours = ?, description = ?, latitude = ?, longitude = ? WHERE id = ?',
        [mall.address, mall.city, mall.openingHours, mall.description, mall.latitude, mall.longitude, mallId]
      );
    }
    const [parking] = await db.execute('SELECT id FROM parking_facilities WHERE mall_id = ? LIMIT 1', [mallId]);
    if (!parking.length) {
      await db.execute(
        'INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours, layout_description) VALUES (?, ?, ?, ?, ?, ?)',
        [mallId, mall.parkingName, mall.totalBays, mall.rate, mall.openingHours, mall.layout]
      );
    } else {
      await db.execute(
        'UPDATE parking_facilities SET name = ?, total_bays = ?, rate_description = ?, operating_hours = ?, layout_description = ? WHERE id = ?',
        [mall.parkingName, mall.totalBays, mall.rate, mall.openingHours, mall.layout, parking[0].id]
      );
    }
  }
  if (!catalogNames.length) return;
  const placeholders = catalogNames.map(() => '?').join(', ');
  const [obsolete] = await db.execute(`SELECT id FROM malls WHERE name NOT IN (${placeholders})`, catalogNames);
  for (const row of obsolete) {
    await db.execute('DELETE FROM situation_reports WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM mall_events WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM saved_malls WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM trip_plans WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM notifications WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM parking_facilities WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM interaction_logs WHERE mall_id = ?', [row.id]).catch(() => {});
    await db.execute('DELETE FROM malls WHERE id = ?', [row.id]);
  }
}

export async function ensureTodayEvents() {
  for (const event of mallEventCatalog) {
    const [malls] = await db.execute('SELECT id FROM malls WHERE name = ?', [event.mallName]);
    if (!malls[0]) continue;
    await db.execute(
      `INSERT IGNORE INTO mall_events (mall_id, title, event_date) VALUES (?, ?, CURDATE())`,
      [malls[0].id, event.title]
    );
  }
}

export async function ensureAppTables() {
  await db.execute(`CREATE TABLE IF NOT EXISTS saved_malls (
    user_id BIGINT UNSIGNED NOT NULL,
    mall_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, mall_id)
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS trip_plans (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    mall_id BIGINT UNSIGNED NOT NULL,
    status ENUM('PLANNING', 'NAVIGATING', 'ARRIVED', 'CANCELLED') NOT NULL DEFAULT 'PLANNING',
    planned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    navigation_at TIMESTAMP NULL,
    arrived_at TIMESTAMP NULL,
    cancelled_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_trip_user_status (user_id, status)
  )`);
  await db.execute(`ALTER TABLE interaction_logs
    MODIFY interaction_type ENUM('search', 'view', 'navigation', 'favourite', 'planning', 'arrival', 'trip_cancelled') NOT NULL`);
  await db.execute(`CREATE TABLE IF NOT EXISTS mall_events (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    mall_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(180) NOT NULL,
    event_date DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_mall_event_day (mall_id, title, event_date)
  )`);
  await db.execute('ALTER TABLE parking_facilities ADD COLUMN layout_description VARCHAR(180) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN usual_mall_id BIGINT UNSIGNED NULL').catch(() => {});
  await db.execute('ALTER TABLE malls ADD COLUMN latitude DECIMAL(10,7) NULL').catch(() => {});
  await db.execute('ALTER TABLE malls ADD COLUMN longitude DECIMAL(10,7) NULL').catch(() => {});
  await db.execute(`CREATE TABLE IF NOT EXISTS situation_reports (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    mall_id BIGINT UNSIGNED NOT NULL,
    kind ENUM('traffic', 'entrance_queue', 'lot_closed', 'other') NOT NULL,
    detail VARCHAR(180) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_situation_mall_time (mall_id, created_at),
    INDEX idx_situation_user_time (user_id, created_at)
  )`);
}

function sampleIntensity(name, hour, weekday) {
  const busyLot = /Pyramid Indoor|Lagoon|Geo|Square/i.test(name);
  const weekend = weekday === 0 || weekday === 6;
  const evening = hour >= 18 ? 3 : hour >= 14 ? 2 : 1;
  return (busyLot ? 4 : 2) + evening + (weekend ? 2 : 0);
}

export async function ensureHistoricalDemandSamples() {
  const [malls] = await db.execute('SELECT id, name FROM malls');
  if (!malls.length) return;
  const [[{ evening }]] = await db.execute(
    `SELECT COUNT(*) evening FROM interaction_logs
     WHERE user_id IS NULL AND HOUR(created_at) IN (19, 21)
       AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  const [[{ covered }]] = await db.execute(
    `SELECT COUNT(DISTINCT mall_id) covered FROM interaction_logs
     WHERE user_id IS NULL AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  if (Number(evening) >= 80 && Number(covered) >= malls.length) return;
  await db.execute(
    `DELETE FROM interaction_logs WHERE user_id IS NULL AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  const types = ['search', 'view', 'view', 'navigation', 'favourite', 'planning'];
  const rows = [];
  for (let dayShift = 3; dayShift <= 27; dayShift += 1) {
    const weekday = new Date(Date.now() - dayShift * 86400000).getDay();
    for (const hour of [12, 15, 19, 21]) {
      for (const mall of malls) {
        const count = sampleIntensity(mall.name, hour, weekday);
        for (let index = 0; index < count; index += 1) {
          const minute = String(10 + index).padStart(2, '0');
          const clock = `${String(hour).padStart(2, '0')}:${minute}:00`;
          rows.push([null, mall.id, types[index % types.length], dayShift, clock]);
        }
      }
    }
  }
  for (let offset = 0; offset < rows.length; offset += 80) {
    const chunk = rows.slice(offset, offset + 80);
    const placeholders = chunk.map(() => '(?, ?, ?, TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL ? DAY), ?))').join(', ');
    await db.execute(
      `INSERT INTO interaction_logs (user_id, mall_id, interaction_type, created_at) VALUES ${placeholders}`,
      chunk.flat()
    );
  }
}
