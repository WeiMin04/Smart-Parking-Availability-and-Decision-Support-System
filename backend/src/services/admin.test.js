import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mixFromRows,
  normalizeRole,
  normalizeStatus,
  rate,
  sqlDate,
  tripRates,
  validateEventBody,
  validateMallBody,
  validateParkingBody
} from './admin.js';

test('rate is a rounded percentage and stays at 0 without a denominator', () => {
  assert.equal(rate(1, 4), 25);
  assert.equal(rate(2, 0), 0);
});

test('mixFromRows fills every interaction type', () => {
  const mix = mixFromRows([{ interaction_type: 'search', count: 4 }, { type: 'view', count: 2 }]);
  assert.equal(mix.search, 4);
  assert.equal(mix.view, 2);
  assert.equal(mix.arrival, 0);
});

test('normalizeRole only accepts driver and admin', () => {
  assert.equal(normalizeRole('Admin'), 'admin');
  assert.equal(normalizeRole('operator'), null);
});

test('sqlDate keeps a calendar date without a time shift', () => {
  assert.equal(sqlDate('2026-09-12T00:00:00.000Z'), '2026-09-12');
  assert.equal(sqlDate('2026-09-12'), '2026-09-12');
  assert.equal(sqlDate(new Date('2026-09-13T00:00:00+08:00')), '2026-09-13');
});

test('validates mall and parking bodies', () => {
  assert.equal(validateMallBody({ name: 'A', address: '', city: 'KL' }).error, 'Enter a mall address.');
  assert.equal(validateMallBody({ name: 'A', address: '1 Street', city: 'KL' }).value.city, 'KL');
  assert.equal(validateMallBody({ name: 'A', address: '1 Street', city: 'KL', status: 'inactive' }).value.status, 'inactive');
  assert.match(validateMallBody({ name: 'A', address: '1 Street', city: 'KL', status: 'gone' }).error, /active or inactive/);
  const withCoords = validateMallBody({
    name: 'A',
    address: '1 Street',
    city: 'KL',
    latitude: '3.0738',
    longitude: '101.6080'
  });
  assert.equal(withCoords.value.latitude, 3.0738);
  assert.equal(withCoords.value.longitude, 101.608);
  assert.match(validateMallBody({ name: 'A', address: '1 Street', city: 'KL', latitude: 120 }).error, /Latitude/);
  assert.equal(validateMallBody({ name: 'A', address: '1 Street', city: 'KL', latitude: '', longitude: '' }).value.latitude, null);
  assert.equal(normalizeStatus('Active'), 'active');
  assert.equal(validateParkingBody({ mallId: 1, name: 'P1', totalBays: -2 }).error, 'Total bays must be a whole number of 0 or more.');
  assert.equal(validateParkingBody({ mallId: 1, name: 'P1', totalBays: 200 }).value.totalBays, 200);
  assert.equal(validateParkingBody({ mallId: 1, name: 'P1', layoutDescription: 'Basement B1 and B2' }).value.layoutDescription, 'Basement B1 and B2');
  assert.equal(validateParkingBody({ mallId: 1, name: 'P1', status: 'inactive' }, { partial: true }).value.status, 'inactive');
});

test('validates event dates and trip funnel rates', () => {
  assert.match(validateEventBody({ mallId: 1, title: 'Sale', eventDate: '12/09/2026' }).error, /YYYY-MM-DD/);
  assert.equal(validateEventBody({ mallId: 1, title: 'Sale', eventDate: '2026-09-12' }).value.eventDate, '2026-09-12');
  const rates = tripRates({ PLANNING: 10, NAVIGATING: 6, ARRIVED: 4, CANCELLED: 2 });
  assert.equal(rates.planToArrivalRate, 20);
  assert.equal(rates.cancelRate, 9);
});
