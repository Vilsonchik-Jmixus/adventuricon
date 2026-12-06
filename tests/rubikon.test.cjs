const assert = require('node:assert/strict');
const test = require('node:test');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { activeView, initialState, migrateState, reducer } = require('../electron/model.cjs');
const { rememberMapAction, undoMapAction } = require('../electron/map-history.cjs');
const { createDesktopSettings, exportedName } = require('../electron/desktop-settings.cjs');
const { createCampaignStore, encodeCampaign } = require('../electron/campaigns.cjs');
const Geometry = require('../ui/map-geometry.js');
const TokenStyle = require('../ui/token-style.js');

test('new placements hide all roles and get distinct frames while existing and manual frames persist', () => {
  let state = initialState();
  const place = (type, payload, prefs = { hideNewTokens: true, randomTokenFrames: true }) => {
    state = reducer(state, { type, payload }, {}, prefs);
    return activeView(state);
  };
  const roles = ['player', 'ally', 'enemy'];
  for (const [col, role] of roles.entries()) {
    const actor = place('combatant:add', { role }).combatants.at(-1);
    place('token:add', { id: actor.id, col, row: 1 });
  }
  const automatic = activeView(state).tokens;
  assert.ok(automatic.every(token => token.hidden));
  assert.equal(new Set(automatic.map(token => token.tokenFrame)).size, roles.length);
  const actor = place('combatant:add', { tokenFrame: 'sapphire' }).combatants.at(-1);
  place('token:add', { id: actor.id, col: 3, row: 1 });
  const other = place('combatant:add').combatants.at(-1);
  place('token:add', { id: other.id, col: 4, row: 1 }, { hideNewTokens: false, randomTokenFrames: false });
  state = migrateState(JSON.parse(encodeCampaign(state)));
  const view = activeView(state);
  assert.deepEqual(view.tokens.slice(0, 3), automatic);
  assert.equal(TokenStyle.frameFor(view.combatants[3], view.tokens[3]), 'sapphire');
  assert.equal(view.tokens[4].hidden, undefined);
  assert.equal(view.tokens[4].tokenFrame, undefined);
});

test('group moves stop individual tokens at a wall and undo as a single map action', () => {
  let state = initialState();
  const apply = (type, payload) => { state = reducer(state, { type, payload }); };
  apply('combatant:add', { name: 'Страж' });
  apply('combatant:add', { name: 'Мира' });
  const [guard, mira] = activeView(state).combatants.map(actor => actor.id);
  apply('token:add', { id: guard, col: 1, row: 1 });
  apply('token:add', { id: mira, col: 1, row: 4 });
  apply('terrain:add', { kind: 'wall', a: { x: 192, y: 0 }, b: { x: 192, y: 150 } });
  apply('combat:next');
  const prior = state.boards[0], changes = {};
  const action = { type: 'token:move-group', payload: { anchor: mira, ids: [guard, mira], col: 5, row: 4 } };
  state = reducer(state, action, changes);
  assert.equal(changes.blocked, 1);
  assert.deepEqual(activeView(state).tokens.map(({ col, row }) => [col, row]), [[2, 1], [5, 4]]);
  assert.equal(activeView(state).movementUsed, 5);
  const undo = rememberMapAction(action, prior, state.boards[0]);
  assert.deepEqual(undoMapAction(state, undo).boards[0].tokens, prior.tokens);
  apply('token:settings', { id: guard, elevation: -5 });
  apply('token:settings', { ids: [mira, guard], elevation: 10, heightMode: 'relative' });
  assert.deepEqual(activeView(state).tokens.map(token => token.elevation), [5, 10]);
  apply('token:visibility', { ids: [guard, mira], hidden: true });
  assert.ok(activeView(state).tokens.every(token => token.hidden));
  apply('token:effect', { ids: [mira, guard], effect: 'invisible', mode: 'add', rounds: 2 });
  assert.ok(activeView(state).combatants.every(actor => actor.durations.invisible === 2));
  apply('token:effect', { ids: [guard, mira], effect: 'invisible', mode: 'remove' });
  assert.ok(activeView(state).combatants.every(actor => !actor.conditions.includes('invisible')));
});

test('the group planner keeps hex spacing and gives the same answer when only the anchor changes', () => {
  for (const gridType of ['hex-point', 'hex-flat', 'free']) {
    const map = { grid: 64, offsetX: 0, offsetY: 0, gridType };
    const tokens = [{ combatantId: 'a', size: 1, col: 2, row: 3 }, { combatantId: 'b', size: 1, col: 4, row: 4 }];
    const ids = new Set(['a', 'b']);
    const destination = { col: 7, row: 7 };
    const planned = Geometry.groupMove(map, [], tokens, ids, 'a', destination);
    const second = planned.find(token => token.id === 'b');
    assert.ok(planned.every(token => !token.blocked));
    assert.deepEqual(Geometry.groupMove(map, [], tokens, ids, 'b', second), planned);
    const a = Geometry.cellCenter(map, 2, 3), b = Geometry.cellCenter(map, 4, 4);
    const movedA = Geometry.cellCenter(map, 7, 7), movedB = Geometry.cellCenter(map, second.col, second.row);
    assert.ok(Math.abs((b.x - a.x) - (movedB.x - movedA.x)) < 0.0001);
    assert.ok(Math.abs((b.y - a.y) - (movedB.y - movedA.y)) < 0.0001);
  }
});

test('external MP3 preferences survive reload and an exported campaign carries the sound with it', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'adv-rubikon-'));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const preferences = createDesktopSettings(root);
  assert.equal(preferences.values.startMode, 'window');
  const asset = randomUUID() + '.mp3';
  const musicFolder = path.join(root, 'MP3');
  const file = path.join(musicFolder, exportedName('Ночная бухта: дождь', asset));
  await fs.mkdir(musicFolder);
  await fs.writeFile(file, 'test track');
  preferences.save({ musicMode: 'folder', musicFolder, bitrate: 320, hideNewTokens: false });
  preferences.setTrack('main', asset, file);
  const reopened = createDesktopSettings(root);
  assert.equal(reopened.values.bitrate, 320);
  assert.equal(reopened.values.hideNewTokens, false);
  assert.equal(reopened.track('main', asset), file);
  const campaigns = createCampaignStore(root, reopened.track);
  const original = campaigns.load('main');
  const state = reducer(original.state, { type: 'music:save-import', payload: { asset, title: 'Дождь', bitrate: 320 } });
  const archive = path.join(root, 'duplicate.adv');
  await campaigns.exportArchive(archive, state);
  const imported = campaigns.select(await campaigns.importArchive(archive));
  assert.equal(imported.state.music.tracks[0].bitrate, 320);
  assert.equal(reopened.track(campaigns.index.active, asset), undefined);
  assert.equal(await fs.readFile(path.join(imported.assets, asset), 'utf8'), 'test track');
});
