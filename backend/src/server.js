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
import { ensureAdminUser, ensureAppTables, ensureHistoricalDemandSamples, ensureMallCatalog, ensureParkingRateData, ensureTodayEvents } from './config/ensureSchema.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env'), override: true });

const app = express();
app.use(cors({ origin: true }));
app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/malls', mallRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/saved', savedRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/places', placeRoutes);
app.use('/api/parking-rates', parkingRateRoutes);
app.use((error, _req, res, _next) => { console.error(error); res.status(500).json({ message: 'An unexpected server error occurred.' }); });

const port = process.env.PORT || 4000;
ensureAppTables()
  .then(() => ensureMallCatalog())
  .then(() => ensureParkingRateData())
  .then(() => ensureTodayEvents())
  .then(() => ensureHistoricalDemandSamples())
  .then(() => ensureAdminUser())
  .then((admin) => app.listen(port, () => {
    console.log(`API listening on ${port}`);
    if (admin?.email) console.log(`Admin account ready: ${admin.email} / ${admin.password}`);
  }))
  .catch((error) => {
    console.error('Unable to prepare database tables.', error);
    process.exit(1);
  });
