import { Router } from 'express';
import { nearbyParkingAt, nearbyParkingFor, placeDetailsFor } from '../services/places.js';
import { computeRouteMetrics } from '../services/routeEta.js';

const router = Router();

router.get('/map-config', (_req, res) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || '';
  if (!apiKey) return res.status(503).json({ message: 'Google Maps is not configured.' });
  res.json({ apiKey });
});

router.post('/route', async (req, res, next) => {
  try {
    const origin = {
      latitude: Number(req.body.originLat ?? req.body.origin?.latitude ?? req.body.origin?.lat),
      longitude: Number(req.body.originLng ?? req.body.origin?.longitude ?? req.body.origin?.lng)
    };
    const destination = {
      latitude: Number(req.body.destinationLat ?? req.body.destination?.latitude ?? req.body.destination?.lat),
      longitude: Number(req.body.destinationLng ?? req.body.destination?.longitude ?? req.body.destination?.lng)
    };
    if (![origin.latitude, origin.longitude, destination.latitude, destination.longitude].every(Number.isFinite)) {
      return res.status(400).json({ message: 'Origin and destination coordinates are required.' });
    }
    const route = await computeRouteMetrics(origin, destination);
    res.json(route);
  } catch (error) { next(error); }
});

router.post('/nearby', async (req, res, next) => {
  try {
    const query = String(req.body.query || req.body.name || '').trim();
    const placeId = String(req.body.placeId || '').trim();
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude);
    if (!query && !hasCoords && !placeId) {
      return res.status(400).json({ message: 'Enter a place to search, or click a place on the map.' });
    }

    let result;
    if (placeId || hasCoords) {
      const details = placeId ? await placeDetailsFor(placeId) : null;
      result = await nearbyParkingAt({
        latitude: details?.latitude ?? latitude,
        longitude: details?.longitude ?? longitude,
        name: details?.name || query || 'Selected place',
        address: details?.address || req.body.address || '',
        id: details?.id || placeId
      });
    } else {
      result = await nearbyParkingFor(query);
    }

    if (!result.place) return res.status(404).json({ message: 'Google could not find that place.' });
    res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

export default router;
