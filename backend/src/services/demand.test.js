import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDemand, recommendationText } from './demand.js';

test('classifies no activity as low demand', () => {
  assert.deepEqual(classifyDemand({}), { score: 0, level: 'low', label: 'Low demand' });
});

test('weights navigation activity more heavily than a view', () => {
  assert.equal(classifyDemand({ navigationRequests: 5 }).level, 'moderate');
  assert.equal(classifyDemand({ views: 5 }).level, 'low');
});

test('caps demand at 100 and gives a matching recommendation', () => {
  const demand = classifyDemand({ searches: 30, views: 30, navigationRequests: 30 });
  assert.equal(demand.score, 100);
  assert.equal(demand.level, 'very_high');
  assert.match(recommendationText(demand), /alternative mall/i);
});
