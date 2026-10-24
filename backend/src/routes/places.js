import { Router } from 'express';
import { nearbyParkingFor } from '../services/places.js';

const router = Router();

router.get('/map-config', (_req, res) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || '';
  if (!apiKey) return res.status(503).json({ message: 'Google Maps is not configured.' });
  res.json({ apiKey });
});

router.post('/nearby', async (req, res, next) => {
  try {
    const query = String(req.body.query || '').trim();
    if (!query) return res.status(400).json({ message: 'Enter a place to search.' });
    const result = await nearbyParkingFor(query);
    if (!result.place) return res.status(404).json({ message: 'Google could not find that place.' });
    res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

export default router;
