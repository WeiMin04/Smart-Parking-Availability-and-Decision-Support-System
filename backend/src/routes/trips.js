import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { cancelTripRecord, findActiveTrip, findTripForUser, listTripsForUser, logBehaviour } from '../services/trips.js';
import { eventTodayForMall, parkingRiskMessage } from '../services/events.js';
import { demandFor, recommendationText, shouldNotifyForecastChange } from '../services/demand.js';

const router = Router();
router.use(requireAuth);

async function withDemand(trip) {
  if (!trip) return null;
  const demand = await demandFor(trip.mallId);
  return { ...trip, demand, recommendation: recommendationText(demand, demand.forecast) };
}

router.get('/', async (req, res, next) => {
  try {
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    const allowed = ['PLANNING', 'NAVIGATING', 'ARRIVED', 'CANCELLED'];
    if (status && !allowed.includes(status)) {
      return res.status(400).json({ message: 'Use PLANNING, NAVIGATING, ARRIVED, or CANCELLED.' });
    }
    const trips = await listTripsForUser(req.user.id, { limit: req.query.limit, status });
    res.json({ trips });
  } catch (error) { next(error); }
});

async function notifyIfDemandRose(userId, mallId, previous, current) {
  if (!userId) return null;
  const active = await findActiveTrip(userId);
  const plannedHere = Boolean(active && Number(active.mallId) === Number(mallId));
  const demandRose = current.score > previous.score && current.level !== previous.level && ['high', 'very_high'].includes(current.level);
  const forecastRose = shouldNotifyForecastChange(previous.forecast, current.forecast, plannedHere);
  if (!demandRose && !forecastRose) return null;
  const [malls] = await db.execute('SELECT name FROM malls WHERE id = ?', [mallId]);
  const name = malls[0]?.name || 'This mall';
  const eventTitle = await eventTodayForMall(mallId);
  const message = forecastRose && !demandRose
    ? `Your planned trip may be affected. ${name} is usually ${current.forecast.label.toUpperCase()} around your arrival window.`
    : parkingRiskMessage({
      mallName: name,
      eventTitle,
      plannedTrip: plannedHere,
      demandLevel: current.level
    });
  const [result] = await db.execute('INSERT INTO notifications (user_id, mall_id, message) VALUES (?, ?, ?)', [userId, mallId, message]);
  return { id: result.insertId, mallId: Number(mallId), message, isRead: false };
}

router.get('/active', async (req, res, next) => {
  try {
    res.json({ trip: await withDemand(await findActiveTrip(req.user.id)) });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const trip = await findTripForUser(req.params.id, req.user.id);
    if (!trip) return res.status(404).json({ message: 'Trip not found.' });
    res.json({ trip: await withDemand(trip) });
  } catch (error) { next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const mallId = Number(req.body.mallId);
    const replace = Boolean(req.body.replace);
    if (!mallId) return res.status(400).json({ message: 'Choose a mall to plan.' });
    const [malls] = await db.execute("SELECT id, name FROM malls WHERE id = ? AND status = 'active'", [mallId]);
    if (!malls[0]) return res.status(404).json({ message: 'Mall not found or inactive.' });

    const active = await findActiveTrip(req.user.id);
    if (active && Number(active.mallId) === mallId) {
      return res.json({ trip: await withDemand(active) });
    }
    if (active && !replace) {
      return res.status(409).json({
        code: 'ACTIVE_TRIP',
        message: `You already have an active trip to ${active.mallName}.`,
        trip: await withDemand(active)
      });
    }
    if (active && replace) await cancelTripRecord(active);

    const [result] = await db.execute(
      'INSERT INTO trip_plans (user_id, mall_id, status) VALUES (?, ?, ?)',
      [req.user.id, mallId, 'PLANNING']
    );
    await logBehaviour(req.user.id, mallId, 'planning');
    const trip = await findTripForUser(result.insertId, req.user.id);
    res.status(201).json({ trip: await withDemand(trip) });
  } catch (error) { next(error); }
});

router.post('/:id/navigate', async (req, res, next) => {
  try {
    const trip = await findTripForUser(req.params.id, req.user.id);
    if (!trip) return res.status(404).json({ message: 'Trip not found.' });
    if (trip.status === 'CANCELLED') return res.status(400).json({ message: 'This trip was cancelled.' });
    if (trip.status === 'ARRIVED') return res.status(400).json({ message: 'Arrival is already confirmed for this trip.' });
    if (trip.status !== 'PLANNING' && trip.status !== 'NAVIGATING') {
      return res.status(400).json({ message: 'Plan this trip before starting navigation.' });
    }
    const previous = await demandFor(trip.mallId);
    if (trip.status === 'PLANNING') {
      await db.execute("UPDATE trip_plans SET status = 'NAVIGATING', navigation_at = CURRENT_TIMESTAMP WHERE id = ?", [trip.id]);
      await logBehaviour(req.user.id, trip.mallId, 'navigation');
    }
    const demand = await demandFor(trip.mallId);
    const notification = trip.status === 'PLANNING'
      ? await notifyIfDemandRose(req.user.id, trip.mallId, previous, demand)
      : null;
    const next = await findTripForUser(trip.id, req.user.id);
    res.json({ trip: await withDemand(next), demand, notification });
  } catch (error) { next(error); }
});

router.post('/:id/arrive', async (req, res, next) => {
  try {
    const trip = await findTripForUser(req.params.id, req.user.id);
    if (!trip) return res.status(404).json({ message: 'Trip not found.' });
    if (trip.status === 'CANCELLED') return res.status(400).json({ message: 'This trip was cancelled.' });
    if (trip.status === 'ARRIVED') return res.json({ trip: await withDemand(trip) });
    if (trip.status !== 'NAVIGATING') return res.status(400).json({ message: 'Start navigation before confirming arrival.' });
    await db.execute("UPDATE trip_plans SET status = 'ARRIVED', arrived_at = CURRENT_TIMESTAMP WHERE id = ?", [trip.id]);
    await logBehaviour(req.user.id, trip.mallId, 'arrival');
    const next = await findTripForUser(trip.id, req.user.id);
    res.json({ trip: await withDemand(next) });
  } catch (error) { next(error); }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const trip = await findTripForUser(req.params.id, req.user.id);
    if (!trip) return res.status(404).json({ message: 'Trip not found.' });
    if (trip.status === 'ARRIVED') return res.status(400).json({ message: 'An arrived trip cannot be cancelled.' });
    if (trip.status !== 'CANCELLED') await cancelTripRecord(trip);
    const next = await findTripForUser(trip.id, req.user.id);
    res.json({ trip: next });
  } catch (error) { next(error); }
});

export default router;
