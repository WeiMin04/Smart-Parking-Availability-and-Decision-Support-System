const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const NEARBY_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchNearby';
const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location';
const KLANG_VALLEY = { latitude: 3.139, longitude: 101.6869 };
const PARKING_RADIUS_METRES = 1500;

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

function googleApiKey() {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    const error = new Error('Nearby parking from Google needs a Places API key on the server.');
    error.status = 503;
    throw error;
  }
  return key;
}

async function placesRequest(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleApiKey(),
      'X-Goog-FieldMask': FIELD_MASK
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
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
  const response = await fetch(`https://places.googleapis.com/v1/${resource}`, {
    headers: {
      'X-Goog-Api-Key': googleApiKey(),
      'X-Goog-FieldMask': 'id,displayName,formattedAddress,location'
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) return null;
  return mapGooglePlace(payload);
}

function resolveSearchTerm(query) {
  const term = String(query || '').trim();
  if (/^klcc$/i.test(term)) return 'Suria KLCC, Kuala Lumpur City Centre';
  return term;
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
  const parking = found
    .map((item) => {
      const mapped = mapGooglePlace(item);
      return {
        ...mapped,
        distanceKm: distanceKm(place, mapped),
        rate: null
      };
    })
    .filter((item) => item.id && Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
    .sort((left, right) => (left.distanceKm ?? 99) - (right.distanceKm ?? 99));
  return { place, parking };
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
