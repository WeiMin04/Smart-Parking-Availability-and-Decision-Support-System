export function mapsQuery(place: { name?: string; address?: string; city?: string; latitude?: number | null; longitude?: number | null }) {
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`;
  return [place.name, place.address, place.city].filter(Boolean).join(', ');
}

export function mapsDirectionsUrl(place: Parameters<typeof mapsQuery>[0]) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapsQuery(place))}&travelmode=driving`;
}

export function mapsPlaceUrl(place: Parameters<typeof mapsQuery>[0]) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery(place))}`;
}

export function mapsNearbyParkingUrl(place: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`parking near ${place}, Klang Valley`)}`;
}

const KLANG_VALLEY = { lat: 3.139, lng: 101.6869 };

function trafficPoint(place?: { latitude?: number | null; longitude?: number | null } | null, zoom = 14) {
  const lat = Number(place?.latitude);
  const lng = Number(place?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng, zoom };
  return { ...KLANG_VALLEY, zoom: 12 };
}

/** Live road colours. Google’s iframe embed does not include this layer, so the page uses Waze. */
export function mapsTrafficEmbedSrc(place?: { latitude?: number | null; longitude?: number | null } | null, zoom = 14, pin = false) {
  const point = trafficPoint(place, zoom);
  const marker = pin ? '&pin=1' : '';
  return `https://embed.waze.com/iframe?zoom=${point.zoom}&lat=${point.lat}&lon=${point.lng}${marker}&ct=livemap`;
}

export function mapsGoogleTrafficUrl(place?: { latitude?: number | null; longitude?: number | null } | null, zoom = 14) {
  const point = trafficPoint(place, zoom);
  return `https://www.google.com/maps/@${point.lat},${point.lng},${point.zoom}z/data=!5m1!1e1`;
}

export function mapsEmbedSrc(place: Parameters<typeof mapsQuery>[0]) {
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return mapsTrafficEmbedSrc(place, 16, true);
  return `https://maps.google.com/maps?q=${encodeURIComponent(mapsQuery(place))}&z=16&output=embed`;
}

export function mapsAreaEmbedSrc(place?: { latitude?: number | null; longitude?: number | null } | null) {
  return mapsTrafficEmbedSrc(place, place ? 16 : 12, Boolean(place));
}

export function openMaps(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}
