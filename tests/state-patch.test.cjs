const { test } = require('node:test');
const assert = require('node:assert/strict');
const { encode, decode } = require('../ui/state-patch.js');
const { initialState, activeView, reducer } = require('../electron/model.cjs');
const { playerMapActors } = require('../electron/combat-rules.cjs');

test('ordered array patches round-trip replacements, moves, append, shrink and nested edits', () => {
  const values = Array.from({ length: 10 }, (_, id) => ({ id }));
  const cases = [values.slice(), values.slice(0, 3), values.slice(3), [],
    values.toSpliced(1, 0, { id: 20 }), values.with(4, { id: 70 }), values.toSpliced(8, 1),
    values.toReversed(), values.concat({ id: 100 }), [{ id: 0 }]];
  for (const old of cases) for (const current of cases) {
    const before = { tokens: old, music: { tracks: old, volume: .5 }, story: { notes: old, links: [] } };
    const after = { tokens: current, music: { tracks: current, volume: .5 }, story: { ...before.story, notes: current } };
    const restored = decode(structuredClone(encode(after, before)), structuredClone(before));
    assert.deepEqual(restored, after);
  }
  const input = { story: { notes: values, links: [] } };
  const change = { story: { ...input.story, notes: values.with(2, { id: 11 }) } };
  const restored = decode(structuredClone(encode(change, input)), input);
  assert.equal(restored.story.links, input.story.links);
  assert.equal(restored.story.notes[0], input.story.notes[0]);
  assert.equal(restored.story.notes[2].id, 11);
  assert.equal(input.story.notes[2].id, 2);
});

test('one movement in a large campaign sends only one token or note and successive snapshots stay in sync', () => {
  let state = initialState(), view = activeView(state), received = structuredClone(view);
  function step(type, payload) {
    state = reducer(state, { type, payload });
    const updated = activeView(state);
    const patch = structuredClone(encode(updated, view));
    received = decode(patch, received);
    assert.deepEqual(received, updated);
    view = updated;
    return patch;
  }
  for (let i = 0; i < 40; i++) {
    step('combatant:add', { role: i % 2 ? 'enemy' : 'player', name: 'Страж ' + i });
    step('token:add', { id: view.combatants[i].id, col: i, row: 1 });
    step('story:save', { title: 'Глава ' + i, body: 'История города. '.repeat(100), x: 30, y: 30 });
  }
  const id = view.combatants[20].id;
  assert.equal(step('token:move', { id, col: 21, row: 2 }).tokens.items.length, 1);
  assert.equal(step('story:move', { id: view.story.notes[15].id, x: -55, y: 160 }).story.notes.items.length, 1);
  const wound = step('combatant:hp', { id, expression: '-4' });
  assert.equal(wound.combatants.items.length, 1);
  assert.equal(wound.mapCombatants.items.length, 1);
  step('combat:next');
  step('token:visibility', { id, hidden: true });
  step('combatant:remove', { id });
  step('battle:create', { title: 'Башня' });
  step('map:create', { title: 'Лестница' });
});

test('public projection cache never reuses a hidden name or HP after a display change', () => {
  const party = [{ id: 'hero', role: 'player', name: 'Имя героя', hp: 8, maxHp: 10 },
    { id: 'mob', role: 'enemy', name: 'Настоящее имя', hp: 5, maxHp: 100 }];
  const cache = new WeakMap();
  const original = playerMapActors(party, true, undefined, cache);
  const masked = playerMapActors(party, true, new Map([['mob', '?']]), cache);
  assert.equal(masked[0], original[0]);
  assert.equal(masked[1].name, '?');
  assert.equal(masked[1].hp, undefined);
  const privateView = playerMapActors(party, false, undefined, cache);
  assert.equal(privateView[0].hp, undefined);
  assert.equal(privateView[1].name, 'Настоящее имя');
});
