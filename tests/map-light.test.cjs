const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, migrateState, activeView, reducer } = require('../electron/model.cjs');
const { rememberMapAction, undoMapAction } = require('../electron/map-history.cjs');
const { style, defaults } = require('../ui/map-terrain.js');

test('light settings preserve legacy lamps, clip invalid input and survive save and undo', () => {
  const legacy = initialState();
  const oldLamp = { kind: 'light', id: 'legacy', a: { x: 120, y: 240 }, radius: 185.5 };
  legacy.boards[0].terrain = [oldLamp];
  const original = migrateState(legacy);
  assert.deepEqual(style(activeView(original).terrain[0]), defaults);
  const action = { type: 'terrain:edit-light', payload: {
    id: 'legacy', color: '#AEE9FC', animation: 'shimmer', intensity: 83, radius: 274,
  } };
  const edited = reducer(original, action);
  const saved = migrateState(JSON.parse(JSON.stringify(edited)));
  const lamp = activeView(saved).terrain[0];
  assert.deepEqual(lamp, { ...oldLamp, ...action.payload, color: '#aee9fc' });
  assert.deepEqual(activeView(original).terrain[0], oldLamp);
  const entry = rememberMapAction(action, original.boards[0], edited.boards[0]);
  assert.deepEqual(activeView(undoMapAction(edited, entry)).terrain, [oldLamp]);
  const invalid = reducer(saved, { type: 'terrain:edit-light', payload: {
    id: 'legacy', color: 'var(--bad)', animation: 'unknown', intensity: 110, radius: 6,
  } });
  assert.deepEqual(activeView(invalid).terrain[0], { ...lamp, intensity: 100, radius: 8 });
  assert.throws(() => reducer(saved, { type: 'terrain:edit-light', payload: { id: 'deleted' } }), /удалён/);
  assert.throws(() => reducer(saved, { type: 'terrain:edit-light', payload: { id: 'legacy', expectedMapId: 'stale' } }), /переключилась/);
});
