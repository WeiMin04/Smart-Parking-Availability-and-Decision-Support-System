import { rankMalls } from './demand.js';

// One row per independent scenario. Never derive a choice from the model.
export function compareChoices(scenarios) {
  const rows = scenarios.map(({ candidates, choice, preferences = {}, options = {} }) => {
    const ids = new Set(candidates.map(c => c.id));
    if (ids.size !== candidates.length || ids.size < 4 || !ids.has(choice)) throw new Error('Need a choice and at least four distinct candidates');
    const firstThree = list => list.slice(0, 3).map(c => c.id);
    const baseline = read => firstThree([...candidates].sort((a, b) =>
      (read(a) ?? Infinity) - (read(b) ?? Infinity) || a.id - b.id));
    const history = new Map(Object.entries(preferences).map(([id, value]) => [Number(id), value]));
    return {
      nearest: baseline(c => c.distanceKm),
      demand: baseline(c => c.demand.score),
      weighted: firstThree(rankMalls(candidates, history, { ...options, hasHistory: history.size > 0 })),
      choice
    };
  });
  const agreement = model => rows.length ? rows.filter(r => r[model].includes(r.choice)).length / rows.length : null;
  return { samples: rows.length, top3: { nearest: agreement('nearest'), demand: agreement('demand'), weighted: agreement('weighted') } };
}
