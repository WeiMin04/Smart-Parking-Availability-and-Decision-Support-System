import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import authRoutes from './routes/auth.js';
import mallRoutes from './routes/malls.js';
import adminRoutes from './routes/admin.js';
import notificationRoutes from './routes/notifications.js';

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/malls', mallRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use((error, _req, res, _next) => { console.error(error); res.status(500).json({ message: 'An unexpected server error occurred.' }); });
app.listen(process.env.PORT || 4000, () => console.log(`API listening on ${process.env.PORT || 4000}`));
