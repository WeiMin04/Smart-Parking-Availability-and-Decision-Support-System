#!/usr/bin/env node
// Runs the API startup bootstrap without starting the HTTP server.
// Point it at a disposable database with TEST_DB_NAME=<name>.
import { db } from '../src/config/db.js';
import { runBootstrap } from '../src/config/ensureSchema.js';

try {
  await runBootstrap();
  console.log('bootstrap ok');
} catch (error) {
  console.error('bootstrap failed:', error?.code || '', error?.message || error);
  process.exitCode = 1;
} finally {
  await db.end();
}
