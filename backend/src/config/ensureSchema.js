import { db } from './db.js';

export async function ensureAppTables() {
  await db.execute(`CREATE TABLE IF NOT EXISTS saved_malls (
    user_id BIGINT UNSIGNED NOT NULL,
    mall_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, mall_id)
  )`);
}
