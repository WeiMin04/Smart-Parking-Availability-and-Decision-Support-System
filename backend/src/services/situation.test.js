import test from 'node:test';
import assert from 'node:assert/strict';
import { groupSituationNotes, situationLabel } from './situation.js';

test('situation labels stay out of PDI and stay readable', () => {
  assert.equal(situationLabel('traffic'), 'Slow traffic near this car park');
  assert.equal(situationLabel('other', 'Ambulance queue on Jalan Lagoon Selatan'), 'Ambulance queue on Jalan Lagoon Selatan');
});

test('groups the newest notes per car park', () => {
  const grouped = groupSituationNotes([
    { id: 2, mallId: 6, kind: 'traffic', detail: null, createdAt: '2026-09-15T10:40:00.000Z' },
    { id: 1, mallId: 6, kind: 'entrance_queue', detail: null, createdAt: '2026-09-15T10:20:00.000Z' }
  ]);
  assert.equal(grouped.get(6).length, 2);
  assert.equal(grouped.get(6)[0].kind, 'traffic');
});
