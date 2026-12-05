const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { activeView, initialState, migrateState, reducer } = require('../electron/model.cjs');
const { createCampaignStore } = require('../electron/campaigns.cjs');
const { createCampaignWriter } = require('../electron/campaign-writer.cjs');
const { playerMapActors } = require('../electron/combat-rules.cjs');
const Geometry = require('../ui/map-geometry.js');
const Rules = require('../ui/rules-profile.js');
const Tables = require('../ui/random-tables.js');
const { ScreenThemes } = require('../ui/themes.js');

const apply = (state, type, payload) => reducer(state, { type, payload });

test('editing one table keeps the other tables and their order intact', () => {
  let state = initialState();
  state = apply(state, 'table:save', { title: 'Находки', rows: [{ content: 'Ключ' }] });
  state = apply(state, 'table:save', { title: 'Слухи', rows: [{ content: 'Закрытый тракт' }] });
  const [finds, rumors] = state.customTables;
  state = apply(state, 'table:save', { ...finds, title: 'Находки в подземелье' });
  assert.deepEqual(state.customTables.map(table => table.id), [finds.id, rumors.id]);
  assert.equal(state.customTables[0].title, 'Находки в подземелье');
  assert.equal(state.customTables[1], rumors);
  const edited = state.customTables;
  state = apply(state, 'gallery:add', { title: 'Мост', image: 'bridge.png' });
  assert.equal(state.customTables, edited);
});

test('removing the active combatant advances the fight and completes a round when needed', () => {
  let state = initialState();
  for (const name of ['Страж', 'Мира', 'Дозорный', 'Лучник']) state = apply(state, 'combatant:add', { name });
  const [guard, mira, scout, archer] = activeView(state).order;
  state = apply(state, 'journal:session', { title: 'Дозор' });
  state = apply(state, 'combat:event-save', { title: 'Начался дождь', round: 2 });
  state = apply(state, 'combatant:conditions', { id: guard, conditions: ['prone'], durations: { prone: 1 } });
  for (let i = 0; i < 3; i++) state = apply(state, 'combat:next');
  assert.equal(activeView(state).turn, scout);
  state = apply(state, 'combatant:remove', { id: scout });
  assert.equal(activeView(state).turn, archer);
  assert.equal(activeView(state).round, 1);
  assert.deepEqual(activeView(state).acted, [guard, mira]);
  state = apply(state, 'combatant:remove', { id: archer });
  assert.equal(activeView(state).round, 2);
  assert.equal(activeView(state).turn, guard);
  assert.deepEqual(activeView(state).acted, []);
  assert.equal(activeView(state).movementUsed, 0);
  assert.equal(activeView(state).combatants[0].effects.length, 0);
  assert.equal(activeView(state).roundEvents[0].fired, true);
  assert.equal(state.journal.sessions[0].entries.length, 1);
  state = apply(state, 'combatant:remove', { id: mira });
  assert.equal(activeView(state).turn, guard);
  state = apply(state, 'combatant:remove', { id: guard });
  assert.equal(activeView(state).turn, null);
  assert.equal(activeView(state).round, 1);
});

test('system presets keep selectable tables, mechanics and public fields independent', () => {
  assert.equal(Rules.presets.length, 8);
  assert.equal(Tables.entries.length, 30);
  assert.equal(new Set(Tables.entries.map(table => table.icon)).size, 30);
  for (const profile of Rules.presets) {
    assert.ok(Tables.tableChoices(profile).length > 5);
    assert.ok(new URL(profile.source).hostname);
  }
  for (const { name } of Object.values(ScreenThemes)) assert.equal(name.trim().split(/\s+/).length, 2, name);
  for (const table of Tables.entries) for (const faces of [8, 20, 100]) {
    const ranges = Tables.distribution(table.rows, faces);
    assert.equal(ranges.at(-1).end, faces);
    assert.equal(ranges[0].start, 1);
    for (let i = 1; i < ranges.length; ++i) assert.equal(ranges[i].start, ranges[i - 1].end + 1);
  }
  const profile = id => Rules.normalize({ id });
  assert.match(Rules.check(profile('pathfinder-2'), { difficulty: 10 }, () => 20).degree, /Критический успех/);
  assert.match(Rules.check(profile('cthulhu-7'), { difficulty: 75 }, () => 4).degree, /Трудный успех/);
  assert.equal(Rules.check(profile('fate-core'), { difficulty: 1, modifier: 2 }, () => 3).total, 6);
  assert.match(Rules.check(profile('vampire-v5'), { pool: 2, hunger: 1, difficulty: 4 }, () => 10).degree, /критический/);
  let state = initialState();
  state = apply(state, 'workspace:rules', { id: 'fate-core', tableIds: ['weather'] });
  state = apply(state, 'workspace:rules', { id: 'dnd-2024' });
  state = migrateState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(state.systemTables['fate-core'], ['weather']);
  const quantum = { id: 'quantum', name: 'Quantum Space', custom: true, tableIds: [],
    fieldList: [{ id: 'shield', name: 'Щит', public: true }, { id: 'secret', name: 'Секрет' }],
    reference: { url: 'https://guide.example/', links: [{ url: 'https://guide.example/dice' }] },
    sheets: { url: 'https://sheets.example/' } };
  state = apply(state, 'workspace:rules', quantum);
  state = apply(state, 'combatant:add', { role: 'player', name: 'Капитан', sheet: { shield: 7, secret: 17 } });
  const actor = activeView(state).combatants[0];
  assert.equal(state.rules.reference.links[0].url, 'https://guide.example/dice');
  assert.equal(state.rules.sheets.url, 'https://sheets.example/');
  assert.deepEqual(Tables.tableChoices(state.rules), []);
  const projected = playerMapActors([actor, { ...actor, role: 'enemy' }], true);
  assert.equal(projected[0].sharedFields[0].label, 'Щит');
  assert.equal(projected[0].sheets, undefined);
  assert.equal(projected[1].sharedFields, undefined);
});

test('hex and free grids place tokens, resolve sight and measure difficult terrain', () => {
  for (const gridType of ['hex-point', 'hex-flat']) {
    const map = { grid: 64, offsetX: 11, offsetY: 19, gridType };
    for (const gridEven of [true, false]) for (const cell of [{ col: 0, row: 0 }, { col: 4, row: 3 }, { col: 2, row: 11 }]) {
      const standard = { ...map, gridEven }, center = Geometry.cellCenter(standard, cell.col, cell.row);
      assert.deepEqual(Geometry.cellAt(standard, center.x, center.y), cell);
    }
    const origin = { col: 2, row: 2, size: 1, range: 4 };
    assert.ok(Geometry.visibleCells(map, [origin], []).has('2,2'));
  }
  const map = { grid: 50, gridType: 'free', offsetX: 0, offsetY: 0 };
  const source = Geometry.cellAt(map, 16, 23), target = Geometry.cellAt(map, 116, 23);
  assert.ok(Geometry.validCell(source, map));
  assert.equal(Geometry.movementCost(map, [source, target], [{ x: 41, y: 1, width: 50, height: 50, cost: 2 }]), 15);
});

test('campaign bundle transfers media, map pins and references under new IDs', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'adv-bundle-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const campaigns = createCampaignStore(directory);
  const loaded = campaigns.load('main');
  const asset = randomUUID() + '.png';
  await fs.writeFile(path.join(loaded.assets, asset), 'test image bytes');
  let state = loaded.state;
  state = apply(state, 'map:image', { image: asset });
  state = apply(state, 'story:save', { title: 'Вход', body: 'Реплика', images: [asset] });
  const noteId = state.story.notes[0].id;
  const boardId = state.activeMapId;
  state = apply(state, 'map:pin', { noteId, title: 'Лестница', x: 10, y: 20 });
  state = apply(state, 'map:floor-add', { title: 'Подвал' });
  state = apply(state, 'terrain:add', { kind: 'portal', targetMapId: boardId, a: { x: 10, y: 20 }, exit: { col: 1, row: 1 } });
  state = apply(state, 'scene:save', { title: 'У ворот', mapId: boardId, noteId,
    showQueue: [{ source: 'location', id: 'doomer-yard', caption: 'По пути' }], ready: { map: true } });
  const archive = path.join(directory, 'scene.advpack');
  await campaigns.exportBundle(archive, state, 'scene', [state.scenes[0].id]);
  const target = campaigns.select(campaigns.create('Другой стол'));
  let imported;
  const count = await campaigns.importBundle(archive, () => target.state, next => { imported = next; });
  assert.deepEqual(count, { maps: 2, scenes: 1, actors: 0 });
  const scene = imported.scenes[0], note = imported.story.notes[0];
  const map = imported.boards.find(item => item.id === scene.mapId);
  assert.equal(imported.activeMapId, target.state.activeMapId);
  assert.notEqual(map.id, boardId);
  assert.notEqual(note.id, noteId);
  assert.equal(map.notePins[0].noteId, note.id);
  assert.equal(scene.noteId, note.id);
  assert.equal(scene.showQueue[0].caption, 'По пути');
  assert.equal(imported.boards.find(item => item.title === 'Подвал').terrain[0].targetMapId, map.id);
  assert.notEqual(map.map.image, asset);
  assert.equal(await fs.readFile(path.join(target.assets, map.map.image), 'utf8'), 'test image bytes');
});

test('autosave serializes queued snapshots without overwriting newer edits', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'adv-autosave-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'campaign.json'), other = path.join(directory, 'another-campaign.json');
  const failures = [], saves = createCampaignWriter(error => failures.push(error), 10000);
  saves.save(file, { revision: 1 });
  saves.save(file, { revision: 2 });
  const writing = saves.flushFile(file);
  saves.save(file, { revision: 3 });
  saves.save(other, { revision: 4 });
  await Promise.all([writing, saves.flush()]);
  assert.deepEqual(failures, []);
  assert.equal(JSON.parse(await fs.readFile(file)).revision, 3);
  assert.equal(JSON.parse(await fs.readFile(other)).revision, 4);
});
