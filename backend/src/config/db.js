import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: envPath, override: true });

const host = process.env.DB_HOST === 'localhost' ? '127.0.0.1' : process.env.DB_HOST;

export const db = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  // TEST_DB_NAME lets integration tests and migration checks target a disposable database.
  database: process.env.TEST_DB_NAME || process.env.DB_NAME,
  timezone: '+08:00',
  waitForConnections: true,
  connectionLimit: 10
});
