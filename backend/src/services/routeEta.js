/**
 * Driving distance / ETA via Google Routes API when enabled.
 * Never invents ETA from straight-line distance.
 */

const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const ROUTE_CACHE_TTL_MS = 3 * 60 * 1000;
const ROUTE_FETCH_TIMEOUT_MS = 4500;
const routeCache = new Map();

export function isValidLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function clearRouteCache() {
  routeCache.clear();
}

function cacheKey(oLat, oLng, dLat, dLng) {
  return `${oLat.toFixed(4)},${oLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;
}

export function straightLineDistanceKm(from, to) {
  const fromLat = Number(from?.latitude ?? from?.lat);
  const fromLng = Number(from?.longitude ?? from?.lng);
  const toLat = Number(to?.latitude ?? to?.lat);
  const toLng = Number(to?.longitude ?? to?.lng);
  if (!isValidLatLng(fromLat, fromLng) || !isValidLatLng(toLat, toLng)) {
    return null;
  }
  const a = { lat: fromLat, lng: fromLng };
  const b = { lat: toLat, lng: toLng };
  const earthKm = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * earthKm * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

function routeKey() {
  return process.env.GOOGLE_ROUTES_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
}

export function routesConfigured() {
  return Boolean(routeKey());
}

/**
 * @returns {{
 *   available: boolean,
 *   straightLineKm: number|null,
 *   routeDistanceKm: number|null,
 *   durationMinutes: number|null,
 *   durationInTrafficMinutes: number|null,
 *   distanceLabel: string,
 *   etaLabel: string|null,
 *   method: string,
 *   message?: string
 * }}
 */
export async function computeRouteMetrics(origin, destination) {
  const straightLineKm = straightLineDistanceKm(origin, destination);
  const base = {
    available: false,
    straightLineKm,
    routeDistanceKm: null,
    durationMinutes: null,
    durationInTrafficMinutes: null,
    distanceLabel: straightLineKm != null ? `Straight-line distance ${straightLineKm} km` : 'Distance unavailable',
    etaLabel: null,
    method: 'none'
  };
  const oLat = Number(origin?.latitude ?? origin?.lat);
  const oLng = Number(origin?.longitude ?? origin?.lng);
  const dLat = Number(destination?.latitude ?? destination?.lat);
  const dLng = Number(destination?.longitude ?? destination?.lng);
  if (!isValidLatLng(oLat, oLng) || !isValidLatLng(dLat, dLng)) {
    return { ...base, message: 'Valid latitude (-90..90) and longitude (-180..180) are required.' };
  }
  const key = routeKey();
  if (!key) {
    return {
      ...base,
      message: 'Driving ETA unavailable — Google Routes is not configured.'
    };
  }
  const ck = cacheKey(oLat, oLng, dLat, dLng);
  const cached = routeCache.get(ck);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.value, cached: true };
  }
  try {
    const response = await fetch(ROUTES_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(ROUTE_FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters'
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: oLat, longitude: oLng } } },
        destination: { location: { latLng: { latitude: dLat, longitude: dLng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        languageCode: 'en-MY',
        units: 'METRIC'
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ...base,
        method: 'routes_error',
        message: 'Driving ETA unavailable from Google Routes right now.'
      };
    }
    const route = payload.routes?.[0];
    if (!route) {
      return {
        ...base,
        method: 'routes_empty',
        message: 'No driving route found for those coordinates.'
      };
    }
    const metres = Number(route.distanceMeters);
    const routeDistanceKm = Number.isFinite(metres) ? Math.round((metres / 1000) * 10) / 10 : null;
    const parseDuration = (value) => {
      if (!value) return null;
      const match = String(value).match(/^(\d+)s$/);
      if (!match) return null;
      return Math.max(1, Math.round(Number(match[1]) / 60));
    };
    const durationMinutes = parseDuration(route.staticDuration || route.duration);
    const durationInTrafficMinutes = parseDuration(route.duration);
    const result = {
      available: durationMinutes != null || durationInTrafficMinutes != null,
      straightLineKm,
      routeDistanceKm,
      durationMinutes,
      durationInTrafficMinutes,
      distanceLabel: routeDistanceKm != null
        ? `Route distance ${routeDistanceKm} km`
        : (straightLineKm != null ? `Straight-line distance ${straightLineKm} km` : 'Distance unavailable'),
      etaLabel: durationInTrafficMinutes != null
        ? `About ${durationInTrafficMinutes} min drive (traffic-aware)`
        : durationMinutes != null
          ? `About ${durationMinutes} min drive`
          : null,
      method: 'google_routes'
    };
    if (routeCache.size > 500) routeCache.clear();
    routeCache.set(ck, { value: result, expiresAt: Date.now() + ROUTE_CACHE_TTL_MS });
    return result;
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ...base,
      method: isTimeout ? 'routes_timeout' : 'routes_exception',
      message: isTimeout
        ? 'Driving ETA timed out — falling back to straight-line distance.'
        : 'Driving ETA unavailable — route request failed.'
    };
  }
}
