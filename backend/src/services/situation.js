export const SITUATION_TTL_MINUTES = 45;
export const SITUATION_COOLDOWN_MINUTES = 15;

export const SITUATION_KINDS = {
  traffic: 'Slow traffic near this car park',
  entrance_queue: 'Long queue at the car-park entrance',
  lot_closed: 'Part of the car park looks closed or blocked',
  other: 'Driver note'
};

export function situationLabel(kind, detail) {
  const extra = String(detail || '').trim();
  if (kind === 'other') return extra || SITUATION_KINDS.other;
  const base = SITUATION_KINDS[kind] || SITUATION_KINDS.other;
  return extra ? `${base}: ${extra}` : base;
}

export function mapSituationRow(row) {
  const createdAt = row.createdAt || row.created_at;
  const ageMs = createdAt ? Date.now() - new Date(createdAt).getTime() : 0;
  return {
    id: row.id,
    mallId: Number(row.mallId ?? row.mall_id),
    kind: row.kind,
    detail: row.detail || null,
    label: situationLabel(row.kind, row.detail),
    createdAt,
    minutesAgo: Math.max(0, Math.round(ageMs / 60000))
  };
}

export function groupSituationNotes(rows = [], limitPerMall = 3) {
  const byMall = new Map();
  for (const row of rows) {
    const note = mapSituationRow(row);
    const list = byMall.get(note.mallId) || [];
    if (list.length < limitPerMall) list.push(note);
    byMall.set(note.mallId, list);
  }
  return byMall;
}

export function attachSituationNotes(malls, notesByMall) {
  return malls.map((mall) => ({
    ...mall,
    situationNotes: notesByMall.get(Number(mall.id)) || []
  }));
}
