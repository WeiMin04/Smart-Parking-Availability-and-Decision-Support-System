import assert from 'node:assert/strict';
import test from 'node:test';
import { distanceKm, mapGooglePlace, matchCatalogRate, nearbyParkingAt, withPrimaryParkingOption } from './places.js';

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

test('matchCatalogRate attaches Suria KLCC tariff near the towers', () => {
  const match = matchCatalogRate({
    name: 'KLCC Parking Management',
    latitude: 3.1578,
    longitude: 101.7123
  });
  assert.ok(match?.rate);
  assert.match(match.rate, /RM5|Suria KLCC/i);
  assert.match(match.matchedMall, /KLCC/i);
});

test('matchCatalogRate ignores generic nearby parking names', () => {
  const match = matchCatalogRate({
    name: 'Public Bicycle Parking',
    latitude: 3.1578,
    longitude: 101.7123
  });
  assert.equal(match, null);
});

test('matchCatalogRate ignores far-away unnamed pins', () => {
  const match = matchCatalogRate({
    name: 'Random roadside lot',
    latitude: 3.0,
    longitude: 101.5
  });
  assert.equal(match, null);
});

test('withPrimaryParkingOption lists the clicked mall first and skips near duplicates', () => {
  const place = {
    id: 'mall-1',
    name: 'Suria KLCC',
    address: 'Kuala Lumpur City Centre',
    latitude: 3.1578,
    longitude: 101.7123
  };
  const list = withPrimaryParkingOption(place, [
    {
      id: 'dup',
      name: 'Suria KLCC Parking',
      address: 'KLCC',
      latitude: 3.15785,
      longitude: 101.71235,
      distanceKm: 0,
      rate: null
    },
    {
      id: 'alt',
      name: 'Avenue K Parking',
      address: 'Jalan Ampang',
      latitude: 3.159,
      longitude: 101.714,
      distanceKm: 0.3,
      rate: null
    }
  ]);
  assert.equal(list[0].isPrimary, true);
  assert.equal(list[0].name, 'Suria KLCC');
  assert.equal(list[0].distanceKm, 0);
  assert.ok(list[0].rate);
  assert.equal(list.length, 2);
  assert.equal(list[1].id, 'alt');
});
