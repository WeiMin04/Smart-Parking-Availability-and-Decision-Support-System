import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, errorMessage, readJson } from './api';
import type { MapPlace } from './types';

type LatLngLiteral = { lat: number; lng: number };

type GoogleMapInstance = {
  setCenter: (position: LatLngLiteral) => void;
  setZoom: (zoom: number) => void;
  addListener: (eventName: string, handler: (event: GoogleMapClickEvent) => void) => { remove: () => void };
};

type GoogleMapClickEvent = {
  placeId?: string;
  stop?: () => void;
  latLng?: { lat: () => number; lng: () => number };
};

type GoogleMarker = {
  setPosition: (position: LatLngLiteral) => void;
  setMap: (map: GoogleMapInstance | null) => void;
};

export type MapPlacePick = MapPlace & { placeId?: string };

declare global {
  interface Window {
    google?: {
      maps: {
        Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMapInstance;
        TrafficLayer: new () => { setMap: (map: GoogleMapInstance | null) => void };
        Marker: new (options: { map: GoogleMapInstance; position: LatLngLiteral; title?: string }) => GoogleMarker;
      };
    };
    gm_authFailure?: () => void;
    __parkwiseMapsReady?: () => void;
  }
}

let mapsLoader: Promise<void> | null = null;

function loadGoogleMaps(apiKey: string) {
  if (window.google?.maps?.Map) return Promise.resolve();
  if (!mapsLoader) {
    mapsLoader = new Promise((resolve, reject) => {
      window.__parkwiseMapsReady = () => resolve();
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&callback=__parkwiseMapsReady`;
      script.async = true;
      script.onerror = () => {
        mapsLoader = null;
        reject(new Error('Google Maps could not be loaded.'));
      };
      document.head.appendChild(script);
    });
  }
  return mapsLoader;
}

export function GoogleTrafficMap({ latitude, longitude, zoom, showMarker, title, onPlaceSelect }: {
  latitude: number;
  longitude: number;
  zoom: number;
  showMarker: boolean;
  title: string;
  onPlaceSelect?: (place: MapPlacePick) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleMapInstance | null>(null);
  const marker = useRef<GoogleMarker | null>(null);
  const clickBound = useRef(false);
  const onPlaceSelectRef = useRef(onPlaceSelect);
  const [error, setError] = useState('');

  useEffect(() => {
    onPlaceSelectRef.current = onPlaceSelect;
  }, [onPlaceSelect]);

  useEffect(() => {
    let cancelled = false;
    window.gm_authFailure = () => {
      if (!cancelled) setError('Google Maps rejected this key for live traffic. Enable the Maps JavaScript API on that key.');
    };
    apiFetch('/places/map-config')
      .then(response => readJson<{ apiKey?: string; message?: string }>(response).then(data => ({ response, data })))
      .then(async ({ response, data }) => {
        if (!response.ok || !data.apiKey) throw new Error(data.message || 'Google Maps is not configured.');
        await loadGoogleMaps(data.apiKey);
        if (cancelled || !frame.current || !window.google?.maps) return;
        const position = { lat: latitude, lng: longitude };
        if (!map.current) {
          map.current = new window.google.maps.Map(frame.current, {
            center: position,
            zoom,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            clickableIcons: true
          });
          new window.google.maps.TrafficLayer().setMap(map.current);
        } else {
          map.current.setCenter(position);
          map.current.setZoom(zoom);
        }

        if (!clickBound.current && map.current) {
          clickBound.current = true;
          map.current.addListener('click', (event) => {
            if (!event.placeId || !onPlaceSelectRef.current) return;
            event.stop?.();
            const lat = Number(event.latLng?.lat());
            const lng = Number(event.latLng?.lng());
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            onPlaceSelectRef.current({
              name: 'Selected place',
              address: '',
              latitude: lat,
              longitude: lng,
              placeId: event.placeId
            });
          });
        }

        if (showMarker) {
          if (!marker.current) marker.current = new window.google.maps.Marker({ map: map.current, position, title });
          else marker.current.setPosition(position);
        } else if (marker.current) {
          marker.current.setMap(null);
          marker.current = null;
        }
      })
      .catch(err => {
        if (!cancelled) setError(errorMessage(err, 'Google Maps could not be loaded.'));
      });
    return () => { cancelled = true; };
  }, [latitude, longitude, zoom, showMarker, title]);

  return (
    <div className="google-traffic-map">
      <div ref={frame} role="region" aria-label={title} />
      {error && <p className="empty-state">{error}</p>}
    </div>
  );
}
