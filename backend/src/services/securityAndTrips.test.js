import test from 'node:test';
import assert from 'node:assert/strict';
import { generateResetToken, hashResetToken, isResetTokenValid, resetExpiryDate } from './passwordReset.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { canTransitionTrip } from './trips.js';

test('password reset tokens are random, hashed with sha256, and single-use/expiring', () => {
  const a = generateResetToken();
  const b = generateResetToken();
  assert.notEqual(a, b);
  assert.equal(a.length, 64);
  const hashA = hashResetToken(a);
  assert.equal(hashA.length, 64);
  assert.notEqual(hashA, a);
  assert.equal(hashResetToken(a), hashA);

  const future = resetExpiryDate(20);
  assert.equal(isResetTokenValid({ expires_at: future, used_at: null }), true);
  assert.equal(isResetTokenValid({ expires_at: future, used_at: new Date() }), false);
  assert.equal(isResetTokenValid({ expires_at: new Date(Date.now() - 1000), used_at: null }), false);
  assert.equal(isResetTokenValid(null), false);
});

test('rate limiter allows requests up to max and returns 429 afterwards', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, keyPrefix: 'test' });
  const makeReq = () => ({ ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } });
  const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
      headers,
      get statusCode() { return statusCode; },
      get body() { return body; },
      setHeader(k, v) { headers[k] = v; },
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; }
    };
  };

  let nextCount = 0;
  const res1 = makeRes();
  limiter(makeReq(), res1, () => { nextCount += 1; });
  assert.equal(nextCount, 1);
  assert.equal(res1.headers['RateLimit-Remaining'], '1');

  const res2 = makeRes();
  limiter(makeReq(), res2, () => { nextCount += 1; });
  assert.equal(nextCount, 2);
  assert.equal(res2.headers['RateLimit-Remaining'], '0');

  const res3 = makeRes();
  limiter(makeReq(), res3, () => { nextCount += 1; });
  assert.equal(nextCount, 2);
  assert.equal(res3.statusCode, 429);
  assert.ok(res3.headers['Retry-After']);
});

test('trip state transitions enforce valid lifecycle', () => {
  assert.equal(canTransitionTrip('PLANNING', 'NAVIGATING'), true);
  assert.equal(canTransitionTrip('PLANNING', 'CANCELLED'), true);
  assert.equal(canTransitionTrip('NAVIGATING', 'ARRIVED'), true);
  assert.equal(canTransitionTrip('NAVIGATING', 'CANCELLED'), true);

  // Invalid transitions
  assert.equal(canTransitionTrip('PLANNING', 'ARRIVED'), false);
  assert.equal(canTransitionTrip('ARRIVED', 'CANCELLED'), false);
  assert.equal(canTransitionTrip('ARRIVED', 'PLANNING'), false);
  assert.equal(canTransitionTrip('CANCELLED', 'PLANNING'), false);
  assert.equal(canTransitionTrip('CANCELLED', 'NAVIGATING'), false);
});
