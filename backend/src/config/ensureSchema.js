import bcrypt from 'bcryptjs';
import { db } from './db.js';
import { mallCatalog } from './mallCatalog.js';
import { mallEventCatalog } from './mallEvents.js';
import { ensureCuratedParkingRates } from '../services/parkingRates.js';
import { SEED_FINGERPRINT_SQL, isDemoMode } from './dataPolicy.js';

/** Startup schema upgrade + idempotent seeding, in the order the API server runs it. */
export async function runBootstrap() {
  await ensureAppTables();
  await ensureMallCatalog();
  await ensureParkingRateData();
  if (isDemoMode()) await ensureTodayEvents();
  await ensureHistoricalDemandSamples();
  return ensureAdminUser();
}

export async function ensureAdminUser() {
  const email = (process.env.ADMIN_EMAIL || 'admin@parkwise.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const [existing] = await db.execute('SELECT id, role FROM users WHERE email = ?', [email]);
  if (existing[0]) {
    if (existing[0].role !== 'admin') {
      await db.execute("UPDATE users SET role = 'admin' WHERE id = ?", [existing[0].id]);
    }
    return { created: false, email };
  }
  if (!password || password.length < 8) {
    return { created: false, skipped: true };
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await db.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    ['Parkwise Admin', email, passwordHash, 'admin']
  );
  return { created: true, email };
}

export async function ensureMallCatalog() {
  for (const mall of mallCatalog) {
    const [existing] = await db.execute('SELECT id FROM malls WHERE name = ?', [mall.name]);
    let mallId = existing[0]?.id;
    if (!mallId) {
      const [result] = await db.execute(
        'INSERT INTO malls (name, address, city, opening_hours, description, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [mall.name, mall.address, mall.city, mall.openingHours, mall.description, mall.latitude, mall.longitude, 'active']
      );
      mallId = result.insertId;
    } else {
      // Fill gaps only: values edited in the admin console must survive a restart.
      await db.execute(
        `UPDATE malls SET address = COALESCE(NULLIF(address, ''), ?), city = COALESCE(NULLIF(city, ''), ?),
          opening_hours = COALESCE(opening_hours, ?), description = COALESCE(description, ?),
          latitude = COALESCE(latitude, ?), longitude = COALESCE(longitude, ?) WHERE id = ?`,
        [mall.address, mall.city, mall.openingHours, mall.description, mall.latitude, mall.longitude, mallId]
      );
    }
    const [parking] = await db.execute('SELECT id FROM parking_facilities WHERE mall_id = ? LIMIT 1', [mallId]);
    if (!parking.length) {
      await db.execute(
        'INSERT INTO parking_facilities (mall_id, name, total_bays, rate_description, operating_hours, layout_description, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [mallId, mall.parkingName, mall.totalBays, mall.rate, mall.openingHours, mall.layout, 'active']
      );
    } else {
      await db.execute(
        `UPDATE parking_facilities SET name = COALESCE(NULLIF(name, ''), ?), total_bays = COALESCE(total_bays, ?),
          rate_description = COALESCE(rate_description, ?), operating_hours = COALESCE(operating_hours, ?),
          layout_description = COALESCE(layout_description, ?) WHERE id = ?`,
        [mall.parkingName, mall.totalBays, mall.rate, mall.openingHours, mall.layout, parking[0].id]
      );
    }
  }
  // Admin-created lots and retired names are kept. Use status = inactive instead of deleting history.
}

export async function ensureTodayEvents() {
  for (const event of mallEventCatalog) {
    const [malls] = await db.execute('SELECT id FROM malls WHERE name = ?', [event.mallName]);
    if (!malls[0]) continue;
    await db.execute(
      `INSERT INTO mall_events (mall_id, title, description, event_date)
       VALUES (?, ?, ?, CURDATE())
       ON DUPLICATE KEY UPDATE description = COALESCE(VALUES(description), description)`,
      [malls[0].id, event.title, event.description || null]
    );
  }
}

export async function ensureParkingRateData() {
  await ensureCuratedParkingRates();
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
  await db.execute('CREATE INDEX idx_interaction_user_time ON interaction_logs (user_id, created_at)').catch(() => {});
  await db.execute(`CREATE TABLE IF NOT EXISTS mall_events (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    mall_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(180) NOT NULL,
    description VARCHAR(280) NULL,
    event_date DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_mall_event_day (mall_id, title, event_date)
  )`);
  await db.execute('ALTER TABLE mall_events ADD COLUMN description VARCHAR(280) NULL').catch(() => {});
  await db.execute('ALTER TABLE parking_facilities ADD COLUMN layout_description VARCHAR(180) NULL').catch(() => {});
  await db.execute("ALTER TABLE parking_facilities ADD COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active'").catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN usual_mall_id BIGINT UNSIGNED NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_cost DECIMAL(8,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN preferred_max_distance_km DECIMAL(6,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN prefer_low_crowding TINYINT(1) NOT NULL DEFAULT 0').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 0').catch(() => {});
  await db.execute('ALTER TABLE malls ADD COLUMN latitude DECIMAL(10,7) NULL').catch(() => {});
  await db.execute('ALTER TABLE malls ADD COLUMN longitude DECIMAL(10,7) NULL').catch(() => {});
  await db.execute("ALTER TABLE malls ADD COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active'").catch(() => {});
  await db.execute(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_reset_token_hash (token_hash),
    INDEX idx_reset_user_expires (user_id, expires_at)
  )`);
  await db.execute('ALTER TABLE password_reset_tokens ADD CONSTRAINT fk_reset_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE').catch(() => {});
  await ensureCuratedParkingRates();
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
  await db.execute('ALTER TABLE situation_reports ADD COLUMN hidden_at TIMESTAMP NULL DEFAULT NULL').catch(error => {
    if (error.code !== 'ER_DUP_FIELDNAME') throw error;
  });
  // Foreign keys may already exist on migrated databases; ignore duplicate-constraint errors.
  await db.execute('ALTER TABLE users ADD CONSTRAINT fk_users_usual_mall FOREIGN KEY (usual_mall_id) REFERENCES malls(id) ON DELETE SET NULL').catch(() => {});
  await db.execute('ALTER TABLE trip_plans ADD CONSTRAINT fk_trip_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE trip_plans ADD CONSTRAINT fk_trip_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE situation_reports ADD CONSTRAINT fk_situation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE situation_reports ADD CONSTRAINT fk_situation_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE mall_events ADD CONSTRAINT fk_event_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE saved_malls ADD CONSTRAINT fk_saved_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE').catch(() => {});
  await db.execute('ALTER TABLE saved_malls ADD CONSTRAINT fk_saved_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE').catch(() => {});
  // Phase 2.2: separate real user activity from synthetic/demo samples.
  await db.execute("ALTER TABLE interaction_logs ADD COLUMN data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real'").catch(() => {});
  await db.execute("ALTER TABLE trip_plans ADD COLUMN data_source ENUM('real', 'synthetic') NOT NULL DEFAULT 'real'").catch(() => {});
  await db.execute('CREATE INDEX idx_interaction_logs_source_created ON interaction_logs (data_source, created_at)').catch(() => {});
  await db.execute('CREATE INDEX idx_trip_plans_source_status ON trip_plans (data_source, status)').catch(() => {});
  for (const query of [
    'ALTER TABLE mall_events ADD COLUMN source_url VARCHAR(500) NULL',
    'ALTER TABLE notifications ADD COLUMN trigger_key VARCHAR(100) NULL',
    'CREATE UNIQUE INDEX uq_notification_trigger ON notifications (user_id, trigger_key)',
    'ALTER TABLE trip_plans ADD COLUMN last_level VARCHAR(24) NULL',
    'CREATE UNIQUE INDEX uq_mall_name_city ON malls (name, city)',
    'CREATE UNIQUE INDEX uq_facility_name ON parking_facilities (mall_id, name)',
    'CREATE INDEX idx_events_date_mall ON mall_events (event_date, mall_id)'
  ]) {
    await db.execute(query).catch(error => {
      if (!['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME'].includes(error.code)) throw error;
    });
  }
}

function sampleIntensity(name, hour, weekday) {
  const busyLot = /Pyramid Indoor|Lagoon|Geo|Square/i.test(name);
  const weekend = weekday === 0 || weekday === 6;
  const evening = hour >= 18 ? 3 : hour >= 14 ? 2 : 1;
  return (busyLot ? 4 : 2) + evening + (weekend ? 2 : 0);
}

export async function ensureHistoricalDemandSamples(env = process.env) {
  const [malls] = await db.execute('SELECT id, name FROM malls');
  if (!malls.length) return { relabelled: 0, seeded: 0 };
  // Rows seeded before data_source existed are labelled by their exact seeder fingerprint;
  // genuine signed-out activity stays 'real'.
  const [relabel] = await db.execute(
    `UPDATE interaction_logs
     SET data_source = 'synthetic'
     WHERE data_source = 'real' AND ${SEED_FINGERPRINT_SQL}`
  );
  if (!isDemoMode(env)) return { relabelled: relabel.affectedRows, seeded: 0 };
  const [[{ evening }]] = await db.execute(
    `SELECT COUNT(*) evening FROM interaction_logs
     WHERE data_source = 'synthetic' AND HOUR(created_at) IN (19, 21)
       AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  const [[{ covered }]] = await db.execute(
    `SELECT COUNT(DISTINCT mall_id) covered FROM interaction_logs
     WHERE data_source = 'synthetic' AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  if (Number(evening) >= 80 && Number(covered) >= malls.length) return { relabelled: relabel.affectedRows, seeded: 0 };
  await db.execute(
    `DELETE FROM interaction_logs WHERE data_source = 'synthetic' AND created_at < DATE_SUB(NOW(), INTERVAL 2 DAY)`
  );
  const types = ['search', 'view', 'view', 'navigation', 'favourite', 'planning'];
  const rows = [];
  for (let dayShift = 3; dayShift <= 27; dayShift += 1) {
    const weekday = new Date(Date.now() + 28800000 - dayShift * 86400000).getUTCDay();
    for (const hour of [12, 15, 19, 21]) {
      for (const mall of malls) {
        const count = sampleIntensity(mall.name, hour, weekday);
        for (let index = 0; index < count; index += 1) {
          const minute = String(10 + index).padStart(2, '0');
          const clock = `${String(hour).padStart(2, '0')}:${minute}:00`;
          rows.push([null, mall.id, types[index % types.length], 'synthetic', dayShift, clock]);
        }
      }
    }
  }
  for (let offset = 0; offset < rows.length; offset += 80) {
    const chunk = rows.slice(offset, offset + 80);
    const placeholders = chunk.map(() => '(?, ?, ?, ?, TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL ? DAY), ?))').join(', ');
    await db.execute(
      `INSERT INTO interaction_logs (user_id, mall_id, interaction_type, data_source, created_at) VALUES ${placeholders}`,
      chunk.flat()
    );
  }
  return { relabelled: relabel.affectedRows, seeded: rows.length };
}
