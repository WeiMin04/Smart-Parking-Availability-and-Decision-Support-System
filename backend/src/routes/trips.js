import { notifyActive } from '../services/monitor.js';
import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import {
  cancelTripRecord,
  canTransitionTrip,
  findActiveTrip,
  findTripForUser,
  listTripsForUser,
  logBehaviour,
  withUserTripTransaction
} from '../services/trips.js';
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
  const event = await eventTodayForMall(mallId);
  const eventTitle = typeof event === 'string' ? event : event?.title || null;
  const message = forecastRose && !demandRose
    ? `Your planned trip may be affected. ${name} is usually ${current.forecast.label.toUpperCase()} around your arrival window.`
    : parkingRiskMessage({
      mallName: name,
      eventTitle,
      plannedTrip: plannedHere,
      demandLevel: current.level
    });
  return plannedHere ? notifyActive(active, demandRose ? 'risk' : 'forecast', message) : null;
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
    if (req.body.replace !== undefined && typeof req.body.replace !== 'boolean') {
      return res.status(400).json({ message: 'replace must be a Boolean.' });
    }
    const replace = req.body.replace === true;
    if (!Number.isSafeInteger(mallId) || mallId <= 0) return res.status(400).json({ message: 'Choose a mall to plan.' });
    const outcome = await withUserTripTransaction(req.user.id, async (conn) => {
      const [malls] = await conn.execute("SELECT id FROM malls WHERE id = ? AND status = 'active' LOCK IN SHARE MODE", [mallId]);
      if (!malls.length) return { status: 404 };
      const active = await findActiveTrip(req.user.id, conn);
      if (active && Number(active.mallId) === mallId) {
        return { status: 200, trip: active };
      }
      if (active && !replace) {
        return { status: 409, conflict: true, trip: active };
      }
      if (active && replace) await cancelTripRecord(active, conn);

      const [result] = await conn.execute(
        'INSERT INTO trip_plans (user_id, mall_id, status) VALUES (?, ?, ?)',
        [req.user.id, mallId, 'PLANNING']
      );
      await logBehaviour(req.user.id, mallId, 'planning', conn);
      const trip = await findTripForUser(result.insertId, req.user.id, conn);
      return { status: 201, trip };
    });

    if (outcome.status === 404) return res.status(404).json({ message: 'Mall not found or inactive.' });
    if (outcome.conflict) {
      return res.status(409).json({
        code: 'ACTIVE_TRIP',
        message: `You already have an active trip to ${outcome.trip.mallName}.`,
        trip: await withDemand(outcome.trip)
      });
    }
    res.status(outcome.status).json({ trip: await withDemand(outcome.trip) });
  } catch (error) { next(error); }
});

router.post('/:id/navigate', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    if (!Number.isFinite(tripId)) return res.status(400).json({ message: 'Invalid trip id.' });
    const existing = await findTripForUser(tripId, req.user.id);
    if (!existing) return res.status(404).json({ message: 'Trip not found.' });
    const previous = await demandFor(existing.mallId);

    const outcome = await withUserTripTransaction(req.user.id, async (conn) => {
      const trip = await findTripForUser(tripId, req.user.id, conn);
      if (!trip) return { error: 404, message: 'Trip not found.' };
      if (trip.status === 'CANCELLED') return { error: 400, message: 'This trip was cancelled.' };
      if (trip.status === 'ARRIVED') return { error: 400, message: 'Arrival is already confirmed for this trip.' };
      if (trip.status === 'NAVIGATING') return { trip, transitioned: false };
      if (!canTransitionTrip(trip.status, 'NAVIGATING')) {
        return { error: 400, message: 'Plan this trip before starting navigation.' };
      }
      await conn.execute("UPDATE trip_plans SET status = 'NAVIGATING', navigation_at = CURRENT_TIMESTAMP WHERE id = ?", [trip.id]);
      await logBehaviour(req.user.id, trip.mallId, 'navigation', conn);
      return { trip: await findTripForUser(trip.id, req.user.id, conn), transitioned: true };
    });

    if (outcome.error) return res.status(outcome.error).json({ message: outcome.message });
    const demand = await demandFor(outcome.trip.mallId);
    const notification = outcome.transitioned
      ? await notifyIfDemandRose(req.user.id, outcome.trip.mallId, previous, demand)
      : null;
    res.json({ trip: await withDemand(outcome.trip), demand, notification });
  } catch (error) { next(error); }
});

router.post('/:id/arrive', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    if (!Number.isFinite(tripId)) return res.status(400).json({ message: 'Invalid trip id.' });
    const outcome = await withUserTripTransaction(req.user.id, async (conn) => {
      const trip = await findTripForUser(tripId, req.user.id, conn);
      if (!trip) return { error: 404, message: 'Trip not found.' };
      if (trip.status === 'CANCELLED') return { error: 400, message: 'This trip was cancelled.' };
      if (trip.status === 'ARRIVED') return { trip };
      if (!canTransitionTrip(trip.status, 'ARRIVED')) {
        return { error: 400, message: 'Start navigation before confirming arrival.' };
      }
      await conn.execute("UPDATE trip_plans SET status = 'ARRIVED', arrived_at = CURRENT_TIMESTAMP WHERE id = ?", [trip.id]);
      await logBehaviour(req.user.id, trip.mallId, 'arrival', conn);
      return { trip: await findTripForUser(trip.id, req.user.id, conn) };
    });
    if (outcome.error) return res.status(outcome.error).json({ message: outcome.message });
    res.json({ trip: await withDemand(outcome.trip) });
  } catch (error) { next(error); }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const tripId = Number(req.params.id);
    if (!Number.isFinite(tripId)) return res.status(400).json({ message: 'Invalid trip id.' });
    const outcome = await withUserTripTransaction(req.user.id, async (conn) => {
      const trip = await findTripForUser(tripId, req.user.id, conn);
      if (!trip) return { error: 404, message: 'Trip not found.' };
      if (trip.status === 'ARRIVED') return { error: 400, message: 'An arrived trip cannot be cancelled.' };
      if (trip.status !== 'CANCELLED' && canTransitionTrip(trip.status, 'CANCELLED')) {
        await cancelTripRecord(trip, conn);
      }
      return { trip: await findTripForUser(trip.id, req.user.id, conn) };
    });
    if (outcome.error) return res.status(outcome.error).json({ message: outcome.message });
    res.json({ trip: outcome.trip });
  } catch (error) { next(error); }
});

export default router;
