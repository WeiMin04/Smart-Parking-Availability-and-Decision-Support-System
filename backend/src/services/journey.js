import { estimateParkingCost, noRateReason, pricingContext, selectRate } from './parkingRates.js';

export function journey(query = {}, defaultTravel = 60, now = new Date()) {
  const travel = Number(query.travelMinutes ?? defaultTravel);
  const durationMinutes = Number(query.durationMinutes ?? 120);
  const arrival = query.arrivalAt == null ? new Date(+now + travel * 60000) : new Date(query.arrivalAt);
  const zone = String(query.zone ?? 'standard').trim().toLowerCase();
  if (!Number.isInteger(travel) || travel < 0 || travel > 1440 ||
      !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440 ||
      !zone || zone.length > 50 || !Number.isFinite(+arrival) ||
      (query.arrivalAt != null && !/T.*(Z|[+-]\d\d:\d\d)$/.test(query.arrivalAt))) return null;
  return { arrival, durationMinutes, zone, horizon: (+arrival - now) / 3600000 };
}

export function quote(bundle, { arrival, durationMinutes, zone }) {
  const { dayType, holidayNote } = pricingContext(arrival);
  const rates = bundle?.rates || [];
  const rate = selectRate(rates, { dayType, at: arrival, zone });
  const cost = rate
    ? estimateParkingCost(rate, durationMinutes, { asOfDate: arrival, dayType, arrival, vehicleType: 'car' })
    : { available: false, amount: null, formatted: null, reason: noRateReason(rates, dayType) };
  return { ...cost, dayType, holidayNote, arrivalAt: arrival.toISOString(), zone, rateId: rate?.id ?? null };
}
