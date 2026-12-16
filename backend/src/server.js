import { startMonitor } from './services/monitor.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import authRoutes from './routes/auth.js';
import mallRoutes from './routes/malls.js';
import adminRoutes from './routes/admin.js';
import notificationRoutes from './routes/notifications.js';
import savedRoutes from './routes/saved.js';
import tripRoutes from './routes/trips.js';
import placeRoutes from './routes/places.js';
import parkingRateRoutes from './routes/parkingRates.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { runBootstrap } from './config/ensureSchema.js';
import { db } from './config/db.js';
import { isDemoMode } from './config/dataPolicy.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env'), override: true });

export function allowedCorsOrigins(env = process.env) {
  const configured = String(env.CORS_ORIGINS || env.CLIENT_ORIGIN || '').trim();
  if (configured) {
    return configured.split(',').map((origin) => origin.trim()).filter(Boolean);
  }
  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

const app = express();
const allowedOrigins = allowedCorsOrigins();
app.use(cors({
  origin(origin, callback) {
    // Allow non-browser / same-origin requests without Origin header.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '100kb' }));

const placesLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'places', message: 'Too many map/route requests. Please wait a moment.' });
const writeLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'write', message: 'Too many requests. Please slow down.' });

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  next();
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/malls', mallRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/saved', writeLimiter, savedRoutes);
app.use('/api/trips', writeLimiter, tripRoutes);
app.use('/api/places', placesLimiter, placeRoutes);
app.use('/api/parking-rates', parkingRateRoutes);
app.use((error, _req, res, _next) => {
  if (error.code === 'RATE_OVERLAP') return res.status(409).json({ message: 'Overlapping rate for this zone and day.' });
  if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'This record already exists.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
  console.error(JSON.stringify({ event: 'request_failed', code: error.code || 'internal' }));
  res.status(500).json({ message: 'An unexpected server error occurred.' });
});

const port = process.env.PORT || 4000;
if (!Number.isInteger(+port) || +port < 1 || +port > 65535) throw new Error('Invalid PORT');
if (process.env.NODE_ENV === 'production' && (!process.env.DB_NAME || (process.env.JWT_SECRET || '').length < 32))
  throw new Error('Set DB_NAME and a strong JWT_SECRET before production startup');
runBootstrap()
  .then(async (admin) => {
    const [[connected]] = await db.query('SELECT DATABASE() AS name');
    startMonitor();
    app.listen(port, () => {
      console.log(`API listening on ${port} (database: ${connected.name}${isDemoMode() ? ', DEMO_MODE' : ''})`);
      if (admin?.created) console.log('Initial admin created.');
    });
  })
  .catch((error) => {
    console.error(JSON.stringify({ event: 'bootstrap_failed', code: error.code || 'internal' }));
    process.exit(1);
  });
