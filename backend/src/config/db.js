import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: envPath, override: true });

const host = process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST;

/**
 * TEST_DB_NAME lets integration tests and migration checks target a disposable database.
 * Under the Node test runner without TEST_DB_NAME no database is selected, so a test that
 * reaches the pool by mistake fails with "No database selected" instead of touching DB_NAME.
 */
export function resolveDatabaseName(env = process.env) {
  const live = env.DB_NAME;
  const test = env.TEST_DB_NAME;
  if (test && live && test === live) throw new Error('TEST_DB_NAME must name a disposable database, not DB_NAME.');
  if (test) return test;
  if (env.NODE_TEST_CONTEXT) return undefined;
  return live;
}

export const activeDatabaseName = resolveDatabaseName();

export const db = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  serverPublicKey: process.env.DB_SERVER_PUBLIC_KEY,
  password: process.env.DB_PASSWORD,
  database: activeDatabaseName,
  timezone: '+08:00',
  waitForConnections: true,
  connectionLimit: 10
});

// TIMESTAMP is stored in UTC. Keep SQL calendar functions and legacy DATETIME
// values in sync with mysql2 even when the host or server defaults to UTC.
db.on('connection', connection => {
  connection.query("SET time_zone = '+08:00'", error => {
    if (error) connection.destroy();
  });
});
