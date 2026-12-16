const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, migrateState, activeView, reducer } = require('../electron/model.cjs');
const { rememberMapAction, undoMapAction } = require('../electron/map-history.cjs');
const geometry = require('../ui/map-geometry.js');
const { mapSoundGain } = require('../ui/map-audio.js');
const { randomUUID } = require('node:crypto');

const source = { kind: 'sound', a: { x: 100, y: 100 }, radius: 100,
  trigger: 'auto', volume: 40, loop: true, preset: 'fire', name: 'Фонарь' };

test('sound gain uses the nearest audible party member and respects doors, walls and windows', () => {
  const near = { x: 120, y: 100 }, far = { x: 100, y: 150 };
  const obstacle = { a: { x: 110, y: 0 }, b: { x: 110, y: 300 } };
  const gain = (people, terrain = []) => mapSoundGain(source, people, geometry.blockingWalls(terrain), geometry);
  assert.equal(gain([]), 0);
  assert.equal(gain([source.a, source.a]), 1);
  assert.equal(gain([{ x: 100, y: 200 }]), 0);
  assert.equal(gain([near, far]), 0.8);
  for (const kind of ['wall', 'window', 'door']) {
    const walls = [{ ...obstacle, kind }];
    assert.equal(gain([near], walls), 0);
    assert.equal(gain([near, far], walls), 0.5);
  }
  assert.equal(gain([near], [{ ...obstacle, kind: 'door', open: true }]), 0.8);
});

test('map sounds persist, validate MP3s, resize independently and support undo', () => {
  const state = reducer(initialState(), { type: 'terrain:add', payload: source });
  const original = activeView(state).terrain[0];
  const id = original.id;
  assert.deepEqual(original, { ...source, id, asset: null });
  const action = { type: 'terrain:edit-sound', payload: { id, radius: 12000, volume: -10, asset: randomUUID() + '.mp3' } };
  const edited = reducer(state, action);
  const saved = migrateState(JSON.parse(JSON.stringify(edited)));
  assert.deepEqual(activeView(saved).terrain[0], { ...original, asset: action.payload.asset, preset: null, radius: 8192, volume: 0 });
  assert.deepEqual(activeView(reducer(saved, { type: 'terrain:edit-sound', payload: { id, radius: 34 } })).terrain[0],
    { ...activeView(saved).terrain[0], radius: 34 });
  const history = rememberMapAction(action, state.boards[0], edited.boards[0]);
  assert.deepEqual(activeView(undoMapAction(edited, history)).terrain, [original]);
  assert.throws(() => reducer(state, { type: 'terrain:edit-sound', payload: { id, asset: '../clip.mp3' } }), /MP3/);
  assert.throws(() => reducer(state, { type: 'terrain:add', payload: { ...source, preset: '../fire' } }), /звук/);
  assert.throws(() => reducer(state, { type: 'terrain:edit-sound', payload: { id: 'old' } }), /удалён/);
  const removed = reducer(edited, { type: 'terrain:remove', payload: { id } });
  assert.deepEqual(activeView(removed).terrain, []);
});
