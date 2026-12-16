const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { initialState, activeView, reducer } = require('../electron/model.cjs');
const { encodeCampaign } = require('../electron/campaigns.cjs');
const { readBook, editBook } = require('../electron/adventure-book.cjs');
const { prepareBundle, bundleMedia, mergeBundle } = require('../electron/asset-bundles.cjs');
const { battlemapWalls } = require('../electron/battlemap-walls.cjs');
const { blocked } = require('../ui/map-geometry.js');
const library = require('../ui/battlemaps.js');
const sounds = require('../ui/map-sound-library.js');
const read = name => fs.readFileSync(path.join(__dirname, '..', 'ui', name));

test('100 distinct boards have thumbnails and their generated wall plans match the gallery', () => {
  const hashes = new Set();
  assert.equal(library.groups.length, 10);
  assert.equal(library.all.length, 100);
  assert.equal(library.all.filter(entry => entry.walls).length, 46);
  for (const entry of library.all) {
    const file = read(entry.image);
    assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    assert.equal(read(entry.thumbnail).toString('ascii', 8, 12), 'WEBP');
    hashes.add(createHash('sha256').update(file).digest('hex'));
    const walls = battlemapWalls(entry.id, entry.grid);
    assert.equal(walls.length > 0, entry.walls, entry.id);
    assert.ok(walls.length < 400);
  }
  assert.equal(hashes.size, 100);
  const walls = battlemapWalls('keep-1', 64);
  const cross = y => blocked(walls, { x: 8.5 * 64, y }, { x: 10.5 * 64, y });
  assert.equal(cross(5.5 * 64), false);
  assert.equal(cross(3.5 * 64), true);
});
test('map bundles remap custom MP3 assets without touching built-in sound choices', () => {
  assert.equal(sounds.length, 24);
  for (const sound of sounds) assert.ok(read(sound.src).length > 1000);
  let state = initialState();
  const asset = randomUUID() + '.mp3', renamed = randomUUID() + '.mp3';
  for (const sound of [{ asset }, { preset: 'fire' }]) state = reducer(state, {
    type: 'terrain:add', payload: { kind: 'sound', a: { x: 60, y: 40 }, ...sound }
  });
  const bundle = prepareBundle(state, 'map', [state.activeMapId]);
  assert.deepEqual([...bundleMedia(bundle)], [asset]);
  const copy = mergeBundle(initialState(), bundle, new Map([[asset, renamed]]));
  const [file, builtin] = copy.boards.at(-1).terrain;
  assert.equal(file.asset, renamed);
  assert.equal(builtin.preset, 'fire');
  assert.equal(builtin.asset, null);
});
test('campaign edits reuse unrelated boards, retain book changes and preserve older save snapshots', () => {
  let s = initialState();
  const update = (type, payload = {}) => {
    const before = s, snapshot = JSON.stringify(s);
    encodeCampaign(before);
    s = reducer(s, { type, payload });
    assert.equal(JSON.stringify(before), snapshot);
    assert.equal(encodeCampaign(s), JSON.stringify(s));
    return activeView(s);
  };
  const book = readBook();
  s.adventureBook = book;
  const saved = encodeCampaign(s);
  s = { ...s, adventureBook: editBook(book, { action: 'write', id: book.current, runs: [{ text: 'Подземелье' }] }) };
  assert.notEqual(saved, encodeCampaign(s));
  assert.equal(encodeCampaign(s), JSON.stringify(s));
  const first = s.boards[0];
  update('map:create');
  const board = s.activeMapId;
  update('battle:create');
  update('battle:save', { title: 'Бой', linkedMapId: board });
  const battle = s.activeBattleId;
  const actor = update('combatant:add', { name: 'Маяк' }).combatants[0].id;
  update('token:add', { id: actor });
  update('combatant:remove', { id: actor });
  update('scene:save', { title: 'Башня', mapId: board, battleId: battle });
  const id = update('gallery:add', { image: 'abc.png' }).gallery[0].id;
  update('gallery:rename', { id, title: 'Двор' });
  update('gallery:remove', { id });
  update('map:remove', { id: board });
  update('battle:remove', { id: battle });
  assert.equal(s.scenes[0].mapId, null);
  assert.equal(s.scenes[0].battleId, null);
  assert.equal(s.boards[0], first);
});
