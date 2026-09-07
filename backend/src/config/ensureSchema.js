import { db } from './db.js';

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
}
