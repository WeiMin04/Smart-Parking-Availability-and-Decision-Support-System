function invalidHours(value) {
  if (!value || !/\d:/.test(value)) return false;
  const range = value.match(/^(\d{1,2}):(\d\d)\s*(am|pm)?\s*[-–]\s*(\d{1,2}):(\d\d)\s*(am|pm)?$/i);
  if (!range) return true;
  const [, a, b, c, x, y, z] = range;
  if (!!c !== !!z || +b > 59 || +y > 59) return true;
  if ([a, x].some(h => c ? +h < 1 || +h > 12 : +h > 23)) return true;
  return +a === +x && b === y && c?.toLowerCase() === z?.toLowerCase();
}

const INTERACTION_TYPES = ['search', 'view', 'favourite', 'planning', 'navigation', 'arrival', 'trip_cancelled'];

export function rate(numerator, denominator) {
  return denominator > 0 ? Math.round((Number(numerator) || 0) / Number(denominator) * 100) : 0;
}

export function emptyMix() {
  return Object.fromEntries(INTERACTION_TYPES.map((type) => [type, 0]));
}

export function mixFromRows(rows = []) {
  const mix = emptyMix();
  for (const row of rows) {
    const type = row.interaction_type || row.type;
    if (type in mix) mix[type] = Number(row.count ?? row.total) || 0;
  }
  return mix;
}

export function sqlDate(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const malaysia = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return malaysia.toISOString().slice(0, 10);
}

export function isoStamp(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeRole(role) {
  const value = String(role || '').trim().toLowerCase();
  return value === 'admin' || value === 'driver' ? value : null;
}

export function normalizeStatus(status) {
  const value = String(status || '').trim().toLowerCase();
  return value === 'active' || value === 'inactive' ? value : null;
}

function parseOptionalCoordinate(value, { label, min, max }) {
  if (value === undefined) return { value: undefined };
  if (value === null || value === '') return { value: null };
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    return { error: `${label} must be a number between ${min} and ${max}.` };
  }
  return { value: number };
}

export function validateMallBody(body = {}, { partial = false } = {}) {
  const name = body.name != null ? String(body.name).trim() : undefined;
  const address = body.address != null ? String(body.address).trim() : undefined;
  const city = body.city != null ? String(body.city).trim() : undefined;
  const openingHours = body.openingHours != null || body.opening_hours != null
    ? String(body.openingHours ?? body.opening_hours).trim()
    : undefined;
  if (invalidHours(openingHours)) return { error: 'Invalid opening hours.' };
  const description = body.description != null ? String(body.description).trim() : undefined;
  const statusProvided = Object.prototype.hasOwnProperty.call(body, 'status');
  const status = statusProvided ? normalizeStatus(body.status) : undefined;
  const latitudeProvided = Object.prototype.hasOwnProperty.call(body, 'latitude');
  const longitudeProvided = Object.prototype.hasOwnProperty.call(body, 'longitude');
  const latitude = latitudeProvided
    ? parseOptionalCoordinate(body.latitude, { label: 'Latitude', min: -90, max: 90 })
    : { value: undefined };
  if (latitude.error) return { error: latitude.error };
  const longitude = longitudeProvided
    ? parseOptionalCoordinate(body.longitude, { label: 'Longitude', min: -180, max: 180 })
    : { value: undefined };
  if (longitude.error) return { error: longitude.error };
  if (statusProvided && !status) return { error: 'Status must be active or inactive.' };
  if (!partial) {
    if (!name) return { error: 'Enter a mall name.' };
    if (!address) return { error: 'Enter a mall address.' };
    if (!city) return { error: 'Enter a city.' };
  }
  if (name !== undefined && !name) return { error: 'Enter a mall name.' };
  if (address !== undefined && !address) return { error: 'Enter a mall address.' };
  if (city !== undefined && !city) return { error: 'Enter a city.' };
  return {
    value: {
      name,
      address,
      city,
      openingHours: openingHours === undefined ? undefined : openingHours || null,
      description: description === undefined ? undefined : description || null,
      latitude: latitude.value,
      longitude: longitude.value,
      status: statusProvided ? status : undefined
    }
  };
}

export function validateParkingBody(body = {}, { partial = false } = {}) {
  const mallId = body.mallId != null || body.mall_id != null ? Number(body.mallId ?? body.mall_id) : undefined;
  const name = body.name != null ? String(body.name).trim() : undefined;
  const rateDescription = body.rateDescription != null || body.rate_description != null
    ? String(body.rateDescription ?? body.rate_description).trim()
    : undefined;
  const operatingHours = body.operatingHours != null || body.operating_hours != null
    ? String(body.operatingHours ?? body.operating_hours).trim()
    : undefined;
  if (invalidHours(operatingHours)) return { error: 'Invalid operating hours.' };
  const layoutDescription = body.layoutDescription != null || body.layout_description != null
    ? String(body.layoutDescription ?? body.layout_description).trim()
    : undefined;
  let totalBays = body.totalBays ?? body.total_bays;
  if (totalBays !== undefined && totalBays !== null && totalBays !== '') {
    totalBays = Number(totalBays);
    if (!Number.isInteger(totalBays) || totalBays < 0) return { error: 'Total bays must be a whole number of 0 or more.' };
  } else if (totalBays === '') {
    totalBays = null;
  }
  const statusProvided = Object.prototype.hasOwnProperty.call(body, 'status');
  const status = statusProvided ? normalizeStatus(body.status) : undefined;
  if (statusProvided && !status) return { error: 'Status must be active or inactive.' };
  if (!partial) {
    if (!mallId) return { error: 'Choose a mall for this parking facility.' };
    if (!name) return { error: 'Enter a parking facility name.' };
  }
  if (name !== undefined && !name) return { error: 'Enter a parking facility name.' };
  if (mallId !== undefined && !mallId) return { error: 'Choose a mall for this parking facility.' };
  return {
    value: {
      mallId,
      name,
      totalBays: totalBays === undefined ? undefined : totalBays ?? null,
      rateDescription: rateDescription === undefined ? undefined : rateDescription || null,
      operatingHours: operatingHours === undefined ? undefined : operatingHours || null,
      layoutDescription: layoutDescription === undefined ? undefined : layoutDescription || null,
      status: statusProvided ? status : undefined
    }
  };
}

export function validateEventBody(body = {}, { partial = false } = {}) {
  const mallId = body.mallId != null || body.mall_id != null ? Number(body.mallId ?? body.mall_id) : undefined;
  const title = body.title != null ? String(body.title).trim() : undefined;
  const rawDate = body.eventDate ?? body.event_date;
  const eventDate = rawDate != null ? sqlDate(rawDate) : undefined;
  if (rawDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate || '')) {
    return { error: 'Use an event date in YYYY-MM-DD format.' };
  }
  if (!partial) {
    if (!mallId) return { error: 'Choose a mall for this event.' };
    if (!title) return { error: 'Enter an event title.' };
    if (!eventDate) return { error: 'Enter an event date.' };
  }
  if (title !== undefined && !title) return { error: 'Enter an event title.' };
  if (mallId !== undefined && !mallId) return { error: 'Choose a mall for this event.' };
  return { value: { mallId, title, eventDate } };
}

export function tripRates(counts = {}) {
  const planned = Number(counts.PLANNING) || 0;
  const navigating = Number(counts.NAVIGATING) || 0;
  const arrived = Number(counts.ARRIVED) || 0;
  const cancelled = Number(counts.CANCELLED) || 0;
  const started = planned + navigating + arrived + cancelled;
  return {
    planToNavigationRate: rate(navigating + arrived, planned + navigating + arrived),
    planToArrivalRate: rate(arrived, planned + navigating + arrived),
    navigationToArrivalRate: rate(arrived, navigating + arrived),
    cancelRate: rate(cancelled, started)
  };
}
