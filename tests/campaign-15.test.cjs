const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { initialState, reducer, activeView } = require('../electron/model.cjs');
const { createCampaignStore, encodeCampaign } = require('../electron/campaigns.cjs');
const { searchCampaign } = require('../electron/campaign-search.cjs');
const { rememberMapAction, undoMapAction, inverseMapAction } = require('../electron/map-history.cjs');
const { inspectCampaign } = require('../electron/campaign-check.cjs');
const { partyPreview } = require('../electron/party.cjs');
const { editBook, readBook } = require('../electron/adventure-book.cjs');

const send = (state, type, payload) => reducer(state, { type, payload });
const actor = (state, name, role = 'player', hp = 20) =>
  send(state, 'combatant:add', { role, name, hp, maxHp: 20, resource: 3, maxResource: 5 });
function encounters() {
  let state = actor(initialState(), 'Ворон', 'player', 8);
  const a = activeView(state).combatants[0].id;
  state = send(state, 'combatant:conditions', { id: a, conditions: ['poisoned'], durations: { poisoned: 3 }, exhaustion: 1 });
  state = actor(actor(state, 'Капитан', 'ally'), 'Разбойник', 'enemy');
  const sourceId = state.activeBattleId;
  state = send(state, 'battle:create', { title: 'Второй бой' });
  state = actor(actor(state, 'ВОРОН'), 'Разбойник', 'enemy');
  const b = activeView(state).combatants[0].id;
  state = send(state, 'token:add', { id: b, col: 4, row: 3 });
  state = send(state, 'combat:initiative', { id: b, value: 17 });
  state = send(state, 'combatant:hp', { id: b, expression: '-1' });
  const targetId = state.activeBattleId;
  state = send(state, 'scene:save', { title: 'Утёс', battleId: targetId, mapId: state.activeMapId });
  return { state, sourceId, targetId, a, b };
}
test('scene transfer keeps the staged actor, token and initiative and copies only the reviewed party', () => {
  const { state, sourceId, targetId, a, b } = encounters();
  const draft = partyPreview(state, sourceId, targetId);
  assert.deepEqual(draft.members.map(m => m.match), [b, null]);
  assert.equal(draft.targets.length, 1);
  assert.equal(draft.members[0].effects.find(e => e.id === 'poisoned').rounds, 3);
  const party = { ...draft, pairs: [{ from: a, to: b }, { from: draft.members[1].id, to: null }] };
  const start = send(state, 'battle:select', { id: sourceId });
  const before = encodeCampaign(start);
  const after = send(start, 'scene:open', { id: state.scenes[0].id, party, expectedBattleId: sourceId });
  assert.equal(JSON.stringify(start), before);
  assert.equal(after.activeBattleId, targetId);
  const [hero, enemy, captain] = after.battles[1].combatants;
  assert.equal(after.battles[0], start.battles[0]);
  assert.equal(hero.id, b);
  assert.equal(hero.name, 'ВОРОН');
  assert.equal(hero.initiative, 17);
  assert.equal(hero.hp, 8);
  assert.equal(hero.resource, 3);
  assert.equal(hero.durations.poisoned, 3);
  assert.equal(enemy, start.battles[1].combatants[1]);
  assert.equal(captain.role, 'ally');
  assert.notEqual(captain.id, draft.members[1].id);
  assert.equal(captain.initiative, null);
  assert.equal(after.battles[1].history.length, 0);
  assert.deepEqual(after.boards[0].tokens, start.boards[0].tokens);
  assert.equal(activeView(after).mapCombatants[0].hp, 8);
  assert.equal(encodeCampaign(after), JSON.stringify(after));
});
test('party rejects stale, ambiguous, duplicate, wrong-role and cross-battle selections atomically', () => {
  const { state, sourceId, targetId, a, b } = encounters();
  const preview = partyPreview(state, sourceId, targetId);
  const party = { ...preview, pairs: [{ from: a, to: b }] };
  const changed = send(state, 'combatant:hp', { id: b, expression: '-7' });
  assert.throws(() => send(changed, 'party:import', { party }), /изменилось/);
  const enemy = state.battles[1].combatants[1].id;
  for (const pairs of [[], [{ from: a, to: enemy }], [{ from: preview.members[1].id, to: b }],
    [{ from: a, to: b }, { from: a, to: null }], [{ from: a }]]) {
    assert.throws(() => send(state, 'party:import', { party: { ...party, pairs } }));
  }
  assert.throws(() => send(state, 'party:import', { party, expectedBattleId: sourceId }), /переключился/);
  assert.throws(() => send(state, 'scene:open', { id: state.scenes[0].id, party }), /изменился/);
  const ambiguous = actor(state, 'Ворон');
  assert.equal(partyPreview(ambiguous, sourceId, targetId).members[0].match, null);
  const repeated = actor(send(state, 'battle:select', { id: sourceId }), 'ВОРОН');
  assert.ok(partyPreview(repeated, sourceId, targetId).members.every(item => !item.match));
  assert.equal(activeView(send(state, 'party:import', { party })).combatants[0].hp, 8);
  assert.equal(activeView(changed).combatants[0].hp, 12);
});
test('bookmarks survive editing, search filters gallery and book, indexes invalidate on edits', () => {
  const state = initialState();
  const book = readBook({ pages: [{ id: 'one', title: 'Берег', runs: [{ text: 'Чёрный ' }, { text: 'круг', bold: true }] }] });
  const pinned = editBook(book, { action: 'pin', id: 'one' });
  const edited = editBook(pinned, { action: 'write', id: 'one', title: 'Берег', runs: [{ text: 'Маяк' }] });
  assert.equal(readBook(edited).pages[0].pinned, true);
  assert.equal(editBook(edited, { action: 'pin', id: 'one' }).pages[0].pinned, undefined);
  const campaign = { ...state, adventureBook: pinned, gallery: [{ id: 'art', title: 'Чёрный маяк' }] };
  assert.equal(searchCampaign(campaign, 'черный').length, 2);
  assert.equal(searchCampaign(campaign, 'БЕРЕГ круг', 'page')[0].id, 'one');
  assert.equal(searchCampaign(campaign, '', 'gallery')[0].id, 'art');
  assert.equal(searchCampaign(campaign, 'берег', 'gallery').length, 0);
  assert.equal(searchCampaign({ ...campaign, adventureBook: edited }, 'круг').length, 0);
  const after = send(actor(campaign, 'Финн'), 'battle:save', { title: 'Побережье' });
  assert.equal(searchCampaign(after, 'Финн побережье', 'actor').length, 1);
});
test('campaign check validates cross-references, checks repeated assets once and never triggers play', async () => {
  const { state, sourceId, a } = encounters();
  const book = { pages: [{ id: 'log', runs: [
    { text: 'Ворон', kind: 'actor', id: a, parentId: sourceId }, { text: 'Квартал', kind: 'map', id: 'gone' },
    { image: 'aaa.webp' }, { image: 'aaa.webp' }
  ] }] };
  const broken = { ...state, adventureBook: book, gallery: [{ id: 'card', title: 'Портрет', image: 'bbb.webp' }] };
  const before = JSON.stringify(broken);
  const files = [];
  const report = await inspectCampaign(broken, file => { files.push(file); return file === 'aaa.webp'; });
  assert.equal(report.count, 2);
  assert.equal(report.issues[0].kind, 'page');
  assert.match(report.issues[0].message, /Квартал/);
  assert.match(report.issues[1].title, /Портрет/);
  assert.deepEqual(files, ['aaa.webp', 'bbb.webp']);
  assert.equal(JSON.stringify(broken), before);
});
test('removing a queued image removes only that cue and track rename keeps links intact', () => {
  let state = send(initialState(), 'gallery:add', { title: 'Огонь', image: 'abc.webp' });
  const image = state.gallery[0].id;
  state = send(state, 'music:add', { title: 'Метель', asset: 'abc.mp3' });
  const id = state.music.tracks[0].id;
  state = send(state, 'scene:save', { title: 'Замок', trackId: id,
    showQueue: [{ source: 'gallery', id: image }, { source: 'map' }] });
  const original = state;
  state = send(state, 'music:rename', { id, title: 'Снежная буря' });
  state = send(state, 'gallery:remove', { id: image });
  assert.deepEqual(state.scenes[0].showQueue.map(item => item.source), ['map']);
  assert.equal(original.scenes[0].showQueue.length, 2);
  assert.equal(state.scenes[0].trackId, id);
  assert.equal(searchCampaign(state, 'буря', 'track')[0].id, id);
  assert.equal(original.music.tracks[0].title, 'Метель');
});
test('checkpoint restores media, book and encounters as a new profile, never overwriting the original', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adv-checkpoints-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = createCampaignStore(root), main = store.load('main');
  const state = actor(main.state, 'Мария');
  state.adventureBook = readBook({ pages: [{ id: 'letter', title: 'Письмо', pinned: true, runs: [{ image: 'aaa.webp' }] }] });
  const asset = path.join(main.assets, 'aaa.webp');
  fs.writeFileSync(asset, 'illustration');
  assert.deepEqual(await store.listCheckpoints(), []);
  await assert.rejects(store.saveCheckpoint(state, '   '));
  const id = await store.saveCheckpoint(state, 'До шторма');
  const [saved] = await store.listCheckpoints();
  assert.equal(saved.id, id);
  assert.equal(saved.name, 'До шторма');
  assert.ok(saved.size > 0);
  fs.writeFileSync(asset, 'replacement');
  fs.writeFileSync(main.file, encodeCampaign(actor(state, 'Пётр')));
  const copy = await store.restoreCheckpoint(id);
  assert.notEqual(copy, 'main');
  assert.equal(store.index.active, 'main');
  const second = await store.restoreCheckpoint(id);
  assert.equal(store.index.profiles.find(item => item.id === second).name, 'Первая кампания · До шторма · копия 2');
  const restored = store.select(copy);
  assert.equal(restored.state.battles[0].combatants.length, 1);
  assert.equal(restored.state.adventureBook.pages[0].pinned, true);
  assert.equal(fs.readFileSync(path.join(restored.assets, 'aaa.webp'), 'utf8'), 'illustration');
  assert.deepEqual(await store.listCheckpoints(), []);
  await assert.rejects(store.removeCheckpoint(id));
  assert.equal(store.select('main').state.battles[0].combatants.length, 2);
  await assert.rejects(store.restoreCheckpoint('../campaign'));
  await store.removeCheckpoint(id);
  assert.deepEqual(await store.listCheckpoints(), []);
  assert.equal(fs.readFileSync(asset, 'utf8'), 'replacement');
});
test('grid undo never resurrects a deleted participant, redo respects tokens and player settings', () => {
  const { state, b } = encounters();
  const action = { type: 'map:settings', payload: { gridType: 'hex-flat', playerHealth: false, playerRotation: 90 } };
  const changed = reducer(state, action);
  const record = rememberMapAction(action, state.boards[0], changed.boards[0]);
  const removed = send(changed, 'combatant:remove', { id: b });
  const undone = undoMapAction(removed, record);
  assert.deepEqual(undone.boards[0].tokens, []);
  assert.equal(undone.boards[0].map.playerHealth, state.boards[0].map.playerHealth);
  const redo = inverseMapAction(removed, undone, record);
  const repeated = undoMapAction(undone, redo);
  assert.deepEqual(repeated.boards[0].tokens, []);
  assert.equal(repeated.boards[0].map.playerHealth, false);
  assert.equal(repeated.boards[0].map.playerRotation, 90);
  assert.equal(repeated.boards[0].map.gridType, 'hex-flat');
});
test('undo / redo keeps IDs and drawing order and returns only spent movement in the same turn', () => {
  const { state, b } = encounters();
  const before = send(state, 'combat:next');
  const move = { type: 'token:move', payload: { id: b, col: 7, row: 3 } };
  const moved = reducer(before, move);
  const movement = rememberMapAction(move, before.boards[0], moved.boards[0]);
  const spent = moved.battles[1].movementUsed;
  assert.ok(spent > 0);
  movement.movement = { battleId: moved.activeBattleId, round: 1, actorId: b, spent };
  const undone = undoMapAction(moved, movement);
  assert.equal(undone.battles[1].movementUsed, 0);
  const restored = undoMapAction(undone, inverseMapAction(moved, undone, movement));
  assert.equal(restored.battles[1].movementUsed, spent);
  assert.deepEqual(restored.boards[0].tokens, moved.boards[0].tokens);
  const stroke = { type: 'map:draw', payload: { color: '#ffffff', points: [{ x: 1, y: 1 }, { x: 3, y: 4 }] } };
  const one = reducer(restored, stroke), two = reducer(one, stroke);
  const erase = { type: 'map:erase', payload: { id: two.boards[0].drawings[0].id } };
  const three = reducer(two, erase);
  const erasure = rememberMapAction(erase, two.boards[0], three.boards[0]);
  const restoredInk = undoMapAction(three, erasure);
  const repeated = undoMapAction(restoredInk, inverseMapAction(three, restoredInk, erasure));
  assert.deepEqual(restoredInk.boards[0].drawings, two.boards[0].drawings);
  assert.deepEqual(repeated.boards[0].drawings, three.boards[0].drawings);
});
test('checkpoint exports identical media files as restorable data and survives a missing label', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adv-media-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = createCampaignStore(root), main = store.load('main');
  const one = path.join(main.assets, 'abc.webp');
  fs.writeFileSync(one, 'reused image');
  fs.linkSync(one, path.join(main.assets, 'def.webp'));
  const id = await store.saveCheckpoint(main.state, 'Повтор');
  fs.unlinkSync(path.join(root, 'checkpoints', id + '.json'));
  assert.equal((await store.listCheckpoints())[0].id, id);
  const copy = store.load(await store.restoreCheckpoint(id));
  assert.equal(fs.readFileSync(path.join(copy.assets, 'abc.webp'), 'utf8'), 'reused image');
  assert.equal(fs.readFileSync(path.join(copy.assets, 'def.webp'), 'utf8'), 'reused image');
});

test('moving or removing the middle token never reorders the board when undone or redone', () => {
  let state = actor(actor(actor(initialState(), 'А'), 'Б'), 'В');
  const ids = activeView(state).combatants.map(actor => actor.id);
  for (const [col, id] of ids.entries()) state = send(state, 'token:add', { id, col, row: 1 });
  for (const type of ['token:move', 'token:remove', 'token:visibility']) {
    const action = { type, payload: { id: ids[1], col: 7, row: 6, hidden: true } };
    const next = reducer(state, action);
    const undo = rememberMapAction(action, state.boards[0], next.boards[0]);
    const back = undoMapAction(next, undo);
    assert.deepEqual(back.boards[0].tokens, state.boards[0].tokens);
    assert.deepEqual(undoMapAction(back, inverseMapAction(next, back, undo)).boards[0].tokens, next.boards[0].tokens);
  }
});

test('map view is reused on movement but invalidated on actor edits, visibility and map changes', () => {
  const { state, b, sourceId } = encounters();
  const first = activeView(state);
  const moved = send(state, 'token:move', { id: b, col: 7, row: 6 });
  assert.equal(activeView(moved).mapCombatants, first.mapCombatants);
  const resized = send(moved, 'combatant:edit', { id: b, tokenSize: 2, name: 'Птица', maxHp: 30, hp: 29 });
  assert.equal(activeView(resized).mapCombatants[0].tokenSize, 2);
  const visible = send(resized, 'token:visibility', { id: b, hidden: false });
  assert.equal(activeView(visible).visionOrigins.length, 1);
  const hidden = send(visible, 'token:visibility', { id: b, hidden: true });
  assert.equal(activeView(hidden).visionOrigins.length, 0);
  const previous = send(hidden, 'battle:select', { id: sourceId });
  assert.equal(activeView(previous).mapCombatants[0].name, 'Птица');
  const empty = send(previous, 'map:create', { title: 'Башня' });
  assert.deepEqual(activeView(empty).mapCombatants, []);
  assert.equal(activeView(state).mapCombatants[0].hp, 19);
});
