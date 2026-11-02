import assert from 'node:assert/strict';
import test from 'node:test';
import { distanceKm, mapGooglePlace, nearbyParkingAt } from './places.js';

test('mapGooglePlace keeps the name, address, and coordinates', () => {
  const place = mapGooglePlace({
    id: 'abc',
    displayName: { text: 'KLCC Basement Parking' },
    formattedAddress: 'Kuala Lumpur City Centre',
    location: { latitude: 3.1578, longitude: 101.7123 }
  });
  assert.equal(place.name, 'KLCC Basement Parking');
  assert.equal(place.address, 'Kuala Lumpur City Centre');
  assert.equal(place.latitude, 3.1578);
  assert.equal(place.longitude, 101.7123);
});

test('distanceKm is zero for the same point and about one kilometre for Pavilion', () => {
  const klcc = { latitude: 3.1578, longitude: 101.7123 };
  assert.equal(distanceKm(klcc, klcc), 0);
  assert.equal(distanceKm(klcc, { latitude: 3.149, longitude: 101.7133 }), 1);
});

test('nearbyParkingAt rejects incomplete coordinates without calling Google', async () => {
  const result = await nearbyParkingAt({ latitude: Number.NaN, longitude: 101.71, name: 'Broken' });
  assert.equal(result.place, null);
  assert.deepEqual(result.parking, []);
});
