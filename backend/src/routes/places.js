import { db } from '../config/db.js';
import { Router } from 'express';
import { localNearby, nearbyParkingAt, nearbyParkingFor, placeDetailsFor } from '../services/places.js';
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
    if ((req.body.latitude != null || req.body.longitude != null) &&
        (!hasCoords || Math.abs(latitude) > 90 || Math.abs(longitude) > 180))
      return res.status(400).json({ message: 'Invalid coordinates.' });
    if (!query && !hasCoords && !placeId) {
      return res.status(400).json({ message: 'Enter a place to search, or click a place on the map.' });
    }

    const [rows] = await db.execute("SELECT id, name, address, latitude, longitude FROM malls WHERE status = 'active' ORDER BY name");
    const local = localNearby(rows, query, hasCoords ? { name: query || 'Selected place', address: '', latitude, longitude } : null);
    let result;
    try {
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
    } catch (error) {
      if (local) return res.json(local);
      if (error.status === 400) throw error;
      return res.status(503).json({ message: 'Google Places unavailable. Try a catalogue car park.' });
    }
    if (local && !result.place) return res.json(local);
    if (local && result.place) {
      const matched = new Set(result.parking.map(item => item.matchedMall));
      result.parking.push(...local.parking.filter(item => !matched.has(item.matchedMall)));
    }
    if (!result.place) return res.status(404).json({ message: 'Google could not find that place.' });
    res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

export default router;
