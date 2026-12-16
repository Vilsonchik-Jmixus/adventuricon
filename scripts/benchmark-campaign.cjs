// Run with node scripts/benchmark-campaign.cjs. No user data or disk I/O.
const { initialState, reducer, activeView } = require('../electron/model.cjs');
const { encodeCampaign } = require('../electron/campaigns.cjs');
const state = initialState();
const base = state.boards[0];
state.boards = Array.from({ length: 100 }, (_, i) => ({
  ...base, id: i ? String(i) : base.id, title: 'Карта ' + i,
  terrain: Array.from({ length: 80 }, (_, j) => ({
    kind: 'wall', id: String(j), a: { x: 64 * j, y: 64 }, b: { x: 64 * j, y: 256 }
  }))
}));
state.story.notes = Array.from({ length: 120 }, (_, i) => ({ id: String(i), title: 'Запись ' + i, body: 'Сцена. '.repeat(125) }));
state.battles[0].combatants = Array.from({ length: 40 }, (_, i) => ({
  name: 'Персонаж ' + i, id: String(i), role: 'player', hp: 7, maxHp: 8, conditions: []
}));
const sample = type => {
  const values = [];
  for (let i = 0; i < 25; i++) {
    activeView(state);
    encodeCampaign(state);
    const start = performance.now();
    const result = reducer(state, { type, payload: { id: '1', title: 'Проба', image: 'abc.png' } });
    activeView(result);
    encodeCampaign(result);
    if (i >= 5) values.push(performance.now() - start);
  }
  values.sort((a, b) => a - b);
  console.log(type, values[10].toFixed(3), 'ms (median)');
};
['map:create', 'map:duplicate', 'battle:create', 'gallery:add', 'combatant:remove'].forEach(sample);
