import { googleJson } from './google.js';
import { mallCatalog } from '../config/mallCatalog.js';

const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const NEARBY_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchNearby';
const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location';
const KLANG_VALLEY = { latitude: 3.139, longitude: 101.6869 };
const PARKING_RADIUS_METRES = 1500;
const CATALOG_MATCH_KM = 0.35;

export function mapGooglePlace(place) {
  const latitude = Number(place?.location?.latitude);
  const longitude = Number(place?.location?.longitude);
  return {
    id: String(place?.id || ''),
    name: place?.displayName?.text || 'Parking',
    address: place?.formattedAddress || '',
    latitude,
    longitude
  };
}

export function distanceKm(from, to) {
  if (![from?.latitude, from?.longitude, to?.latitude, to?.longitude].every(Number.isFinite)) return null;
  const earthKm = 6371;
  const dLat = ((to.latitude - from.latitude) * Math.PI) / 180;
  const dLng = ((to.longitude - from.longitude) * Math.PI) / 180;
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * earthKm * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_NAME_TOKENS = new Set([
  'parking', 'park', 'carpark', 'mall', 'centre', 'center', 'lot', 'plaza',
  'shopping', 'sdn', 'bhd', 'management', 'public', 'street', 'jalan'
]);

function namesOverlap(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const tokens = b.split(' ').filter((token) => token.length > 3 && !GENERIC_NAME_TOKENS.has(token));
  return tokens.some((token) => a.includes(token));
}

/** Attach a Parkwise catalog tariff when a Google parking pin is near a named catalog lot. */
export function matchCatalogRate(place) {
  let best = null;
  for (const mall of mallCatalog) {
    const km = distanceKm(place, mall);
    if (km == null || km > CATALOG_MATCH_KM) continue;
    const nameHit = namesOverlap(place.name, mall.name) || namesOverlap(place.name, mall.parkingName);
    // Require a name link so roadside / bicycle lots do not inherit a mall tariff.
    if (!nameHit) continue;
    if (!best || km < best.km) best = { km, mall };
  }
  if (!best) return null;
  return {
    rate: best.mall.rate,
    matchedMall: best.mall.name,
    matchKm: best.km
  };
}

function googleApiKey() {
  const key = process.env.GOOGLE_PLACES_API_KEY || (process.env.NODE_ENV !== 'production' && process.env.GOOGLE_MAPS_API_KEY);
  if (!key) {
    const error = new Error('Nearby parking from Google needs a Places API key on the server.');
    error.status = 503;
    throw error;
  }
  return key;
}

async function placesRequest(url, body) {
  const { response, payload } = await googleJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleApiKey(),
      'X-Goog-FieldMask': FIELD_MASK
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const error = new Error('Google Places could not list parking for that place.');
    error.status = response.status === 400 || response.status === 403 ? 503 : 502;
    throw error;
  }
  return payload.places || [];
}

export async function placeDetailsFor(placeId) {
  const raw = String(placeId || '').trim();
  if (!raw) return null;
  const resource = raw.startsWith('places/') ? raw : `places/${raw}`;
  const { response, payload } = await googleJson(`https://places.googleapis.com/v1/${resource}`, {
    headers: {
      'X-Goog-Api-Key': googleApiKey(),
      'X-Goog-FieldMask': 'id,displayName,formattedAddress,location'
    }
  });
  if (!response.ok) return null;
  return mapGooglePlace(payload);
}

function resolveSearchTerm(query) {
  const term = String(query || '').trim();
  if (/^klcc$/i.test(term)) return 'Suria KLCC, Kuala Lumpur City Centre';
  return term;
}

function isSameParkingOption(primary, item) {
  if (primary?.id && item?.id && primary.id === item.id) return true;
  const km = distanceKm(primary, item);
  return km != null && km <= 0.08 && namesOverlap(primary.name, item.name);
}

/** Put the clicked / searched place first so drivers can navigate to the mall itself. */
export function withPrimaryParkingOption(place, nearby = []) {
  const match = matchCatalogRate(place);
  const primary = {
    ...place,
    distanceKm: 0,
    rate: match?.rate || null,
    matchedMall: match?.matchedMall || null,
    isPrimary: true
  };
  const others = nearby
    .filter((item) => item?.id && Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
    .filter((item) => !isSameParkingOption(primary, item))
    .sort((left, right) => (left.distanceKm ?? 99) - (right.distanceKm ?? 99));
  return [primary, ...others];
}

export async function nearbyParkingAt(origin) {
  const latitude = Number(origin?.latitude);
  const longitude = Number(origin?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { place: null, parking: [] };
  }
  const place = {
    id: String(origin?.id || `map:${latitude.toFixed(5)},${longitude.toFixed(5)}`),
    name: String(origin?.name || 'Selected place').trim() || 'Selected place',
    address: String(origin?.address || '').trim(),
    latitude,
    longitude
  };
  const found = await placesRequest(NEARBY_SEARCH_URL, {
    includedTypes: ['parking'],
    maxResultCount: 12,
    rankPreference: 'DISTANCE',
    locationRestriction: {
      circle: {
        center: { latitude: place.latitude, longitude: place.longitude },
        radius: PARKING_RADIUS_METRES
      }
    }
  });
  const nearby = found
    .map((item) => {
      const mapped = mapGooglePlace(item);
      const match = matchCatalogRate(mapped);
      return {
        ...mapped,
        distanceKm: distanceKm(place, mapped),
        rate: match?.rate || null,
        matchedMall: match?.matchedMall || null,
        isPrimary: false
      };
    })
    .filter((item) => item.id && Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
  return { place, parking: withPrimaryParkingOption(place, nearby) };
}

export async function nearbyParkingFor(query) {
  const term = resolveSearchTerm(query);
  const [targetPlace] = await placesRequest(TEXT_SEARCH_URL, {
    textQuery: `${term}, Klang Valley, Malaysia`,
    pageSize: 1,
    locationBias: { circle: { center: KLANG_VALLEY, radius: 50000 } }
  });
  const place = targetPlace ? mapGooglePlace(targetPlace) : null;
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    return { place: null, parking: [] };
  }
  return nearbyParkingAt(place);
}

// Catalogue data is independent of Google and can be returned without a key.
export function localNearby(rows, query, coordinates) {
  const term = query.toLowerCase().trim();
  const lots = rows.filter(row => row.latitude != null && row.longitude != null).map(row => ({
    ...row, latitude: Number(row.latitude), longitude: Number(row.longitude),
    id: 'catalog-' + row.id, matchedMall: row.name, rate: null
  }));
  const place = coordinates || (term && lots.find(row => row.name.toLowerCase().includes(term)));
  if (!place) return null;
  const parking = lots.map(lot => ({
    ...lot, distanceKm: distanceKm(place, lot), isPrimary: lot.id === place.id
  })).filter(lot => lot.distanceKm != null && lot.distanceKm <= 1.5)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return parking.length ? { place, parking, source: 'catalogue' } : null;
}
