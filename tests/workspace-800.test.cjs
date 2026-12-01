const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialState, reducer, activeView, migrateState } = require('../electron/model.cjs');
const { rememberMapAction, undoMapAction } = require('../electron/map-history.cjs');
const { distance } = require('../ui/rules-profile.js');

test('Campaign sites normalize HTTPS and retain the master’s order after reload', () => {
  const saved = reducer(initialState(), { type: 'workspace:sites', payload: { showRules: false, showSheets: false, sites: [
    { title: ' Экипаж ', url: 'https://crew.example/' },
    { title: 'Правила', url: 'https://rules.example/manual' },
    { title: 'Дубликат', url: 'https://crew.example' },
    { title: 'Неверный протокол', url: 'http://crew.example/' },
    { title: 'С логином', url: 'https://name:password@crew.example/' },
  ] } });
  assert.deepEqual(activeView(migrateState(JSON.parse(JSON.stringify(saved)))).sites, {
    showRules: false, showSheets: false,
    sites: [{ title: 'Экипаж', url: 'https://crew.example/' }, { title: 'Правила', url: 'https://rules.example/manual' }]
  });
  assert.deepEqual(initialState().sites, { showRules: true, showSheets: true, sites: [] });
});

test('Custom distances, resources and timed conditions coexist with the D&D profile', () => {
  let state = initialState();
  const act = (type, payload) => state = reducer(state, { type, payload });
  act('combatant:add', { role: 'player', name: 'Экипаж' });
  const id = activeView(state).combatants[0].id;
  act('combatant:conditions', { id, conditions: ['poisoned'] });
  act('workspace:rules', { custom: true, name: 'Quantum Space', cell: 2, unit: 'м', resource: 'Щит',
    conditions: ['Перегрев', 'Перегрев', 'Разгерметизация'] });
  assert.equal(distance(30, state.rules), '12 м');
  assert.equal(activeView(state).combatants[0].effects.length, 0);
  act('combatant:edit', { id, resource: 12, maxResource: 10 });
  const effect = state.rules.conditions[0].id;
  act('combatant:conditions', { id, conditions: [effect], durations: { [effect]: 1 } });
  let actor = activeView(state).combatants[0];
  assert.equal(actor.resource, 10);
  assert.equal(actor.effects[0].rounds, 1);
  act('combat:next');
  act('combat:next');
  assert.equal(activeView(state).combatants[0].effects.length, 0);
  act('workspace:rules', { custom: false });
  state = migrateState(JSON.parse(JSON.stringify(state)));
  assert.equal(state.rulesSaved.name, 'Quantum Space');
  actor = activeView(state).combatants[0];
  assert.equal(actor.effects[0].id, 'poisoned');
  assert.equal(actor.resource, 10);
});

test('Zone events follow committed routes, open doors once and can be undone', () => {
  let state = initialState();
  const act = (type, payload, changes) => state = reducer(state, { type, payload }, changes);
  act('combatant:add', { role: 'player', name: 'Мира' });
  const id = activeView(state).combatants[0].id;
  act('token:add', { id, col: 0, row: 1 });
  act('terrain:add', { kind: 'door', a: { x: 320, y: 0 }, b: { x: 320, y: 192 } });
  const doorId = activeView(state).terrain[0].id;
  act('zone:save', { x: 128, y: 65, width: 64, height: 64, title: 'Шлюз', doorId });
  const before = state;
  const action = { type: 'token:move', payload: { id, col: 4, row: 1 } };
  const changes = {};
  act(action.type, action.payload, changes);
  assert.equal(changes.zones[0].title, 'Шлюз');
  assert.equal(activeView(state).terrain[0].open, true);
  assert.equal(activeView(state).zones[0].fired, true);
  const undone = undoMapAction(state, rememberMapAction(action, before.boards[0], state.boards[0]));
  assert.equal(activeView(undone).terrain[0].open, false);
  assert.equal(activeView(undone).zones[0].fired, false);
  assert.equal(activeView(undone).tokens[0].col, 0);
  const later = {};
  act('token:move', { id, col: 0, row: 1 }, later);
  assert.equal(later.zones, undefined);
  const another = {};
  act('zone:save', { x: 128, y: 64, width: 64, height: 64, once: false });
  act('token:move', { id, col: 3, row: 3, waypoints: [{ col: 2, row: 1 }] }, another);
  assert.equal(another.zones.length, 1);
  assert.equal(activeView(state).zones[1].fired, false);
  act('token:visibility', { id, hidden: true });
  const hidden = {};
  act('token:move', { id, col: 2, row: 1 }, hidden);
  assert.equal(hidden.zones, undefined);
});
