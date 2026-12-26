const { randomUUID, randomInt } = require('node:crypto');
const { importParty } = require('./party.cjs');
const { roleOf, effectsFor, MANUAL_IDS, revealsFog } = require('./combat-rules.cjs');
const Geometry = require('../ui/map-geometry.js');
const MapLighting = require('../ui/map-terrain.js');
const mapSoundPresets = new Set(require('../ui/map-sound-library.js').map(item => item.id));
const { blockingWalls, validCell, routeBlocked, distanceToSegment, visibleCells, footprintsOverlap } = Geometry;
const { moveSound, ambientIds } = require('../ui/sound-library.js');
const TokenStyle = require('../ui/token-style.js');
const RulesProfile = require('../ui/rules-profile.js');
const { normalizeSites } = require('./reference.cjs');
const { readZone, zoneEntries } = require('./zones.cjs');
const { Locations } = require('../ui/locations.js');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const finite = (n, fallback) => Number.isFinite(Number(n)) ? Number(n) : fallback;
const text = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const nameColorHex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim())
  ? value.trim().toLowerCase() : undefined;
function readNameColor(value) {
  if (typeof value === 'string') return value.trim().toLowerCase() === 'rainbow' ? 'rainbow' : nameColorHex(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const from = nameColorHex(value.from), to = nameColorHex(value.to);
  if (from && to) return { from, to };
}
const tokenLabelReaders = [
  ['nameDisplay', value => ['always', 'hover', 'off'].includes(value) ? value : undefined],
  ['nameSize', value => Number.isFinite(value) ? clamp(Math.round(value), 9, 36) : undefined],
  ['nameText', value => typeof value === 'string' ? text(value, 100) || null : undefined],
  ['nameColor', readNameColor],
];
function tokenLabelFields(source, discardInvalid = false) {
  const fields = [];
  for (const [key, read] of tokenLabelReaders) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key] === null ? null : read(source[key]);
    if (value !== undefined || discardInvalid) fields.push([key, value ?? null]);
  }
  return fields;
}
function setTokenLabels(token, fields) {
  for (const [key, value] of fields) {
    if (value === null) delete token[key];
    else token[key] = value;
  }
  return token;
}
function restoreTokenLabels(tokens) {
  if (!Array.isArray(tokens)) return tokens;
  return tokens.map(token => {
    if (!token || typeof token !== 'object') return token;
    const fields = tokenLabelFields(token, true);
    return fields.length ? setTokenLabels({ ...token }, fields) : token;
  });
}
const newFog = (enabled = false) => ({ enabled, explored: [] });
const newStory = () => ({ notes: [], links: [], strokes: [] });
const newJournal = () => ({ active: null, sessions: [] });
const journalEntry = (body, kind = 'note') => ({ id: randomUUID(), body, kind, date: new Date().toISOString() });
const storyCoordinate = n => clamp(Math.round(finite(n, 0)), -1000000, 1000000);
const gameSizes = { left: 30, middle: 43, top: 60 };
const preparationSizes = { left: 25, middle: 47, top: 53 };
function restoreLayout(saved = {}) {
  return { ...gameSizes, windows: {}, ...saved, mode: saved.mode === 'preparation' ? 'preparation' : 'game',
    preparation: { ...preparationSizes, ...saved.preparation } };
}
function newBattle(title = 'Первый бой') {
  return { id: randomUUID(), title, linkedMapId: null, combatants: [], round: 1, turn: null, acted: [], manualOrder: null, history: [], events: [] };
}
function newBoard(title = 'Первая карта', demo = false) {
  return {
    id: randomUUID(), title, tokens: [], terrain: [], zones: [], drawings: [], templates: [], notePins: [], fog: newFog(),
    map: { image: null, demo, grid: 64, offsetX: 0, offsetY: 0, opacity: 0.3, color: '#d8e6e0', visible: true, playerGrid: true, zoom: 1 }
  };
}
function initialState() {
  const battle = newBattle(), board = newBoard(undefined, true);
  return {
    schema: 2, revision: 0, battles: [battle], boards: [board],
    activeBattleId: battle.id, activeMapId: board.id, gallery: [], bookmarks: [], library: [], story: newStory(), scenes: [], journal: newJournal(),
    music: { folders: ['Общее', 'Бой', 'Атмосфера'], tracks: [], current: null, playing: false, volume: 0.55, loop: true },
    layout: restoreLayout(), rules: RulesProfile.defaults, rulesSaved: null, systemProfiles: [], systemTables: {},
    systemChosen: false, customTables: [], sites: normalizeSites()
  };
}
function migrateState(saved) {
  if (!saved || !saved.music || !saved.layout) throw new Error('Неверный формат сохранения');
  if (saved.schema === 2) {
    if (!Array.isArray(saved.battles) || !Array.isArray(saved.boards) ||
        !saved.battles.some(battle => battle.id === saved.activeBattleId) ||
        !saved.boards.some(board => board.id === saved.activeMapId)) {
      throw new Error('Бои или карты повреждены');
    }
    return { ...saved, layout: restoreLayout(saved.layout), rules: RulesProfile.normalize(saved.rules), sites: normalizeSites(saved.sites),
      rulesSaved: saved.rulesSaved?.custom ? RulesProfile.normalize(saved.rulesSaved) : null,
      systemChosen: saved.systemChosen !== false,
      systemProfiles: Array.isArray(saved.systemProfiles) ? saved.systemProfiles.slice(0, 40).filter(value => value?.custom === true).map(RulesProfile.normalize) : [],
      systemTables: Object.fromEntries(RulesProfile.presets.flatMap(({ id }) => {
        const tables = RulesProfile.tableSelection(saved.systemTables?.[id]);
        return tables ? [[id, tables]] : [];
      })),
      customTables: Array.isArray(saved.customTables) ? saved.customTables.slice(0, 40).map(readCustomTable).filter(Boolean) : [],
      battles: saved.battles.map(restoreRound), bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks : [],
      library: Array.isArray(saved.library) ? saved.library : [],
      story: { ...newStory(), ...saved.story },
      journal: Array.isArray(saved.journal?.sessions) ? saved.journal : newJournal(),
      scenes: Array.isArray(saved.scenes) ? saved.scenes : [],
      boards: saved.boards.map(board => ({ terrain: [], drawings: [], notePins: [], fog: newFog(), ...board,
        tokens: restoreTokenLabels(board.tokens),
        templates: Array.isArray(board.templates) ? board.templates : [],
        zones: Array.isArray(board.zones) ? board.zones.slice(0, 100).map(readZone).filter(Boolean) : [] })) };
  }
  if (saved.schema !== 1 || !Array.isArray(saved.combatants) || !Array.isArray(saved.tokens) || !saved.map) {
    throw new Error('Неверный формат сохранения');
  }
  const { combatants, tokens, map, round, turn, history, gallery, ...base } = saved;
  const battle = restoreRound({ ...newBattle('Текущий бой'), acted: undefined,
    combatants, round: round ?? 1, turn: turn ?? null, history: history ?? [] });
  const board = { ...newBoard('Текущая карта'), map, tokens: restoreTokenLabels(tokens) };
  return {
    ...base, schema: 2, layout: restoreLayout(base.layout), rules: RulesProfile.defaults, rulesSaved: null,
    systemProfiles: [], systemTables: {}, systemChosen: true, customTables: [], sites: normalizeSites(),
    gallery: gallery ?? [], bookmarks: [], library: [], story: newStory(), scenes: [], journal: newJournal(),
    battles: [battle], boards: [board], activeBattleId: battle.id, activeMapId: board.id
  };
}
function battleOrder({ combatants, manualOrder }, rules = RulesProfile.defaults) {
  const stats = rules.initiative === 'stat' ? new Map(combatants.map(actor =>
    [actor.id, Number(RulesProfile.actorSheet(actor, rules)[rules.initiativeField]) || 0])) : null;
  const score = actor => actor.initiative ?? stats?.get(actor.id) ?? -Infinity;
  const byInitiative = [...combatants].sort((a, b) =>
    score(b) === score(a) ? 0 : score(b) - score(a));
  if (!manualOrder) {
    if (rules.initiative !== 'sides') return byInitiative;
    const party = byInitiative.filter(actor => roleOf(actor.role) !== 'enemy');
    const opponents = byInitiative.filter(actor => roleOf(actor.role) === 'enemy');
    return Array.from({ length: Math.max(party.length, opponents.length) }, (_, index) =>
      [party[index], opponents[index]].filter(Boolean)).flat();
  }
  const ranks = new Map(manualOrder.map((id, index) => [id, index]));
  return byInitiative.sort((a, b) => {
    const first = ranks.get(a.id) ?? Infinity, second = ranks.get(b.id) ?? Infinity;
    return first === second ? 0 : first - second;
  });
}
function restoreRound(battle) {
  if (!Array.isArray(battle.events)) battle = { ...battle, events: [] };
  if (Array.isArray(battle.acted)) return battle;
  const ordered = battleOrder(battle);
  const current = ordered.findIndex(c => c.id === battle.turn);
  return { ...battle, acted: current > 0 ? ordered.slice(0, current).map(c => c.id) : [], manualOrder: null };
}
const actorViews = new WeakMap();
function describe(c, rules) {
  const cached = actorViews.get(c);
  if (cached?.rules === rules) return cached.view;
  const sheet = RulesProfile.actorSheet(c, rules);
  const sharedFields = rules.fieldList.filter(field => field.public).map(field => ({
    label: field.name, value: sheet[field.id],
  }));
  const view = { ...c, role: roleOf(c.role), initiativeBonus: c.initiativeBonus ?? 0, effects: effectsFor(c, rules), sharedFields };
  actorViews.set(c, { rules, view });
  return view;
}
let lastView, lastViewState;
const sameEntries = (first, second) => first?.length === second.length && second.every((entry, index) => entry === first[index]);
function choicesFor(entries, previous, choices, battle = false) {
  if (entries === previous) return choices;
  if (entries.length === choices?.length && entries.every(({ id, title, linkedMapId }, i) =>
    id === choices[i].id && title === choices[i].title && (!battle || linkedMapId === choices[i].linkedMapId))) return choices;
  return battle ? entries.map(({ id, title, linkedMapId }) => ({ id, title, linkedMapId })) : entries.map(({ id, title }) => ({ id, title }));
}
function portraitsByBattle(battles, previousBattles, previous = {}) {
  if (battles === previousBattles) return previous;
  const previousRosters = new Map(previousBattles?.map(({ id, combatants }) => [id, combatants]));
  const groups = battles.map(({ id, combatants }) => {
    const old = previous[id];
    if (old && combatants === previousRosters.get(id)) return [id, old];
    const actors = combatants.filter(actor => actor.image);
    if (old?.length === actors.length && actors.every(({ id, name, image }, i) =>
      id === old[i].id && name === old[i].title && image === old[i].image)) return [id, old];
    return [id, actors.map(({ id, name, image }) => ({ id, title: name, image }))];
  });
  return groups.length === Object.keys(previous).length && groups.every(([id, actors]) => previous[id] === actors)
    ? previous : Object.fromEntries(groups);
}
// A token may belong to a different encounter. Keep one projection of the
// visible board, keyed by membership, not by positions. On an HP edit only
// the changed encounter needs to be scanned. Never store mutable draft arrays.
let placedCache;
function placedRoster(battles, tokens) {
  const prior = placedCache;
  const same = prior && (tokens === prior.tokens || (tokens.length === prior.tokens.length &&
    tokens.every((token, i) => token.combatantId === prior.tokens[i].combatantId)));
  if (same && (battles === prior.battles || (battles.length === prior.battles.length &&
      battles.every((battle, i) => battle.combatants === prior.battles[i].combatants)))) return prior;
  const members = same ? prior.members : new Set(tokens.map(t => t.combatantId));
  const groups = battles.map(({ combatants }, i) => {
    if (same && prior.battles[i]?.combatants === combatants) return prior.groups[i];
    return members.size ? combatants.filter(actor => members.has(actor.id)) : [];
  });
  const actors = groups.flat();
  if (same && sameEntries(prior.actors, actors)) {
    placedCache = { ...prior, battles, groups, tokens };
  } else {
    const sizes = new Map(actors.map(actor => [actor.id, TokenStyle.size(actor.tokenSize)]));
    placedCache = { battles, groups, tokens, members, actors, sizes };
  }
  return placedCache;
}
function activeView(state) {
  if (state === lastViewState) return lastView;
  const battle = state.battles.find(entry => entry.id === state.activeBattleId);
  const board = state.boards.find(entry => entry.id === state.activeMapId);
  const previousBattle = lastViewState?.battles.find(entry => entry.id === battle.id);
  const previousBoard = lastViewState?.boards.find(entry => entry.id === board.id);
  const rulesChanged = lastViewState?.rules !== state.rules;
  const rosterChanged = rulesChanged || previousBattle?.combatants !== battle.combatants || lastView?.activeBattleId !== battle.id;
  const mapActorsChanged = rulesChanged || lastViewState?.battles !== state.battles || lastView?.activeMapId !== board.id ||
    (previousBoard?.tokens !== board.tokens && !sameEntries(previousBoard?.tokens.map(token => token.combatantId),
      board.tokens.map(token => token.combatantId)));
  let mapCombatants = lastView?.mapCombatants, visionOrigins = lastView?.visionOrigins;
  if (mapActorsChanged) {
    const placed = placedRoster(state.battles, board.tokens);
    if (placed.rules !== state.rules) {
      placed.rules = state.rules;
      placed.descriptions = placed.actors.map(c => describe(c, state.rules));
    }
    mapCombatants = placed.descriptions;
  }
  if (mapActorsChanged || previousBoard?.tokens !== board.tokens &&
      !sameEntries(previousBoard?.tokens.map(token => !!token.hidden), board.tokens.map(token => !!token.hidden))) {
    const hidden = new Set(board.tokens.filter(token => token.hidden).map(token => token.combatantId));
    const origins = mapCombatants.filter(actor => !hidden.has(actor.id) && revealsFog(actor)).map(actor => actor.id);
    if (!sameEntries(visionOrigins, origins)) visionOrigins = origins;
  }
  const nextOrder = rosterChanged || previousBattle?.manualOrder !== battle.manualOrder ? battleOrder(battle, state.rules).map(c => c.id) : lastView.order;
  lastView = {
    revision: state.revision, music: state.music, layout: state.layout, gallery: state.gallery, bookmarks: state.bookmarks, library: state.library, story: state.story,
    activeBattleId: battle.id, activeMapId: board.id, scenes: state.scenes, notePins: board.notePins,
    battlePortraits: portraitsByBattle(state.battles, lastViewState?.battles, lastView?.battlePortraits),
    battleChoices: choicesFor(state.battles, lastViewState?.battles, lastView?.battleChoices, true),
    mapChoices: choicesFor(state.boards, lastViewState?.boards, lastView?.mapChoices),
    rules: state.rules, rulesSaved: state.rulesSaved, sites: state.sites, zones: board.zones,
    systemProfiles: state.systemProfiles, systemTables: state.systemTables, systemChosen: state.systemChosen, customTables: state.customTables,
    floorChoices: floorChoices(state.boards, board),
    combatants: rosterChanged ? battle.combatants.map(c => describe(c, state.rules)) : lastView.combatants,
    order: sameEntries(lastView?.order, nextOrder) ? lastView.order : nextOrder,
    manualOrder: !!battle.manualOrder,
    round: battle.round, turn: battle.turn, acted: battle.acted, movementUsed: battle.movementUsed ?? 0,
    history: battle.history, roundEvents: battle.events, journal: state.journal,
    nextTurn: battle.turn ? nextOrder.find(id => id !== battle.turn && !battle.acted.includes(id)) ?? nextOrder[0] : null,
    map: board.map, tokens: board.tokens, terrain: board.terrain, drawings: board.drawings, templates: board.templates, fog: board.fog,
    mapCombatants, visionOrigins
  };
  lastViewState = state;
  return lastView;
}
const floorCache = new WeakMap();
const noFloors = Object.freeze([]);
function floorChoices(boards, board) {
  if (!board.floorGroup) return noFloors;
  if (!floorCache.has(boards)) floorCache.set(boards, new Map());
  const groups = floorCache.get(boards);
  if (!groups.has(board.floorGroup)) groups.set(board.floorGroup, boards
    .filter(entry => entry.floorGroup === board.floorGroup)
    .map(({ id, title, floor }) => ({ id, title: floor || title })));
  return groups.get(board.floorGroup);
}
function hpValue(current, max, expression) {
  const s = String(expression).trim();
  if (!/^(?:[+-]\d+|=\d+|\d+)$/.test(s)) throw new Error('Введите -7, +5 или =20');
  const value = s.startsWith('=') ? Number(s.slice(1)) : /^[+-]/.test(s) ? current + Number(s) : Number(s);
  if (!Number.isSafeInteger(value)) throw new Error('Слишком большое число');
  return clamp(value, 0, max);
}
function rememberHealth(battle, combatant) {
  battle.history.push({ id: combatant.id, hp: combatant.hp, maxHp: combatant.maxHp });
  battle.history = battle.history.slice(-50);
}
const initiativeBonus = (value, fallback = 0) => clamp(Math.round(finite(value, fallback)), -50, 50);
function copyCombatant(c, name = c.name) {
  return { ...c, id: randomUUID(), name, hp: c.maxHp, conditions: [], durations: {}, exhaustion: 0, initiativeRoll: null };
}
function conditionDurations(actor, durations) {
  const ids = actor.exhaustion > 0 ? [...actor.conditions, 'exhaustion'] : actor.conditions;
  return Object.fromEntries(ids.flatMap(id => {
    const rounds = durations?.[id];
    return Number.isInteger(rounds) && rounds >= 1 && rounds <= 99 ? [[id, rounds]] : [];
  }));
}
function advanceConditions(actor) {
  if (!actor.durations || !Object.keys(actor.durations).length) return actor;
  const next = { ...actor, conditions: actor.conditions.filter(id => actor.durations[id] !== 1),
    exhaustion: actor.durations.exhaustion === 1 ? 0 : actor.exhaustion };
  next.durations = conditionDurations(next, Object.fromEntries(
    Object.entries(actor.durations).map(([id, rounds]) => [id, rounds - 1])
  ));
  return next;
}
function frameChoice({ tokenFrame, frameManual }) {
  const frame = TokenStyle.frame(tokenFrame)[0];
  return { tokenFrame: frame, frameManual: typeof frameManual === 'boolean' ? frameManual : frame === tokenFrame };
}
function characterFields(p) {
  return { name: text(p.name) || 'Безымянный', image: text(p.image, 100) || null,
    maxHp: clamp(Math.round(finite(p.maxHp, 10)), 1, 999999), role: roleOf(p.role),
    initiativeBonus: initiativeBonus(p.initiativeBonus), movementSound: moveSound(p.movementSound),
    tokenSize: TokenStyle.size(p.tokenSize), visionFeet: TokenStyle.vision(p.visionFeet), ...frameChoice(p),
    ...resourceFields(p) };
}
function characterSheet(payload, rules, actor = {}) {
  const fields = {};
  if (Object.hasOwn(payload, 'speed')) fields.speed = payload.speed == null ? null : clamp(finite(payload.speed, 30), 0, 99999);
  if (payload.sheet && typeof payload.sheet === 'object') {
    fields.sheets = { ...actor.sheets, [rules.id]: RulesProfile.sheetValues(rules, payload.sheet, actor.sheets?.[rules.id]) };
  }
  return fields;
}
function readCustomTable(value) {
  if (typeof value?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(value.id)) return null;
  const rows = (Array.isArray(value.rows) ? value.rows.slice(0, 30) : []).flatMap(row => {
    if (!text(row?.content, 420)) return [];
    return [{ content: text(row.content, 420), weight: clamp(Math.round(finite(row.weight, 1)), 1, 100),
      kind: ['scene', 'npc'].includes(row.kind) ? row.kind : null, ref: text(row.ref, 70) || null }];
  });
  if (!rows.length) return null;
  return { id: value.id, title: text(value.title, 80) || 'Моя таблица', rows, group: 'user',
    dice: clamp(Math.round(finite(value.dice, 20)), Math.max(8, rows.length), 100), icon: RulesProfile.icon(value.icon) };
}
function removeQueuedImages(scenes, source, ids) {
  const remove = ref => ref.source === source && ids.has(ref.id);
  if (!scenes.some(scene => scene.showQueue?.some(remove))) return scenes;
  return scenes.map(scene => scene.showQueue?.some(remove)
    ? { ...scene, showQueue: scene.showQueue.filter(ref => !remove(ref)) } : scene);
}
function readShowQueue(value, state) {
  return (Array.isArray(value) ? value.slice(0, 30) : []).flatMap(ref => {
    const { source, id, caption } = ref ?? {};
    const available = source === 'map' || source === 'location' && Locations.get(id) ||
      source === 'gallery' && state.gallery.some(item => item.id === id) ||
      source === 'portrait' && state.battles.some(battle => battle.combatants.some(actor => actor.id === id && actor.image));
    return available ? [{ source, id: source === 'map' ? null : id, caption: source === 'map' ? '' : text(caption, 100) }] : [];
  });
}
function resourceFields(payload, actor = {}) {
  if (!Object.hasOwn(payload, 'maxResource') && !Object.hasOwn(payload, 'resource')) return {};
  const maxResource = clamp(Math.round(finite(payload.maxResource, actor.maxResource ?? 0)), 0, 999999);
  const resource = clamp(Math.round(finite(payload.resource, actor.resource ?? maxResource)), 0, maxResource);
  return { maxResource, resource };
}
function newCombatant(fields, hp = fields.maxHp) {
  return { ...fields, id: randomUUID(), hp, initiative: null, conditions: [], exhaustion: 0 };
}
const cellIndex = n => clamp(Math.round(finite(n, 0)), 0, 2000);
function tokenSizes(state) {
  return new Map(state.battles.flatMap(battle => battle.combatants.map(actor => [actor.id, TokenStyle.size(actor.tokenSize)])));
}
function placeToken(board, id, { col, row }, sizes, size) {
  if (board.tokens.some(t => t.combatantId === id)) return;
  const occupied = board.tokens.map(token => ({ ...token, size: sizes.get(token.combatantId) ?? 1 }));
  const fits = (col, row) => !occupied.some(token => footprintsOverlap({ col, row, size }, token, board.map));
  if (Number.isFinite(col) && Number.isFinite(row)) {
    if (board.map.gridType !== 'free') { col = cellIndex(col); row = cellIndex(row); }
    if (!validCell({ col, row }, board.map)) throw new Error('Позиция вне карты');
    if (!fits(col, row)) throw new Error('Эта клетка занята');
  } else {
    let index = 0;
    while (!fits(index % 8, Math.floor(index / 8))) index++;
    col = index % 8;
    row = Math.floor(index / 8);
  }
  board.tokens.push({ combatantId: id, col, row });
  return board.tokens.at(-1);
}
function placeNewToken(state, board, actor, position, preferences, sizes = tokenSizes(state)) {
  const token = placeToken(board, actor.id, position, sizes, TokenStyle.size(actor.tokenSize));
  if (!token) return;
  if (preferences.hideNewTokens) token.hidden = true;
  if (preferences.randomTokenFrames && !TokenStyle.manualFrame(actor)) {
    const actors = new Map(state.battles.flatMap(battle => battle.combatants.map(entry => [entry.id, entry])));
    const used = new Set(board.tokens.slice(0, -1).map(entry =>
      TokenStyle.frameFor(actors.get(entry.combatantId) ?? {}, entry)));
    const fresh = TokenStyle.frames.filter(([frame]) => !used.has(frame));
    const choices = fresh.length ? fresh : TokenStyle.frames;
    token.tokenFrame = choices[randomInt(choices.length)][0];
  }
}
function portalCells(target, exit, tokens, sizes) {
  const moving = new Set(tokens.map(token => token.combatantId));
  const occupied = target.tokens.filter(token => !moving.has(token.combatantId)).map(token => ({ ...token, size: sizes.get(token.combatantId) ?? 1 }));
  const walls = blockingWalls(target.terrain);
  const exits = [];
  const candidates = [];
  for (let radius = 0; radius <= 12; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const cell = { col: exit.col + dx, row: exit.row + dy };
        if (validCell(cell, target.map)) candidates.push(cell);
      }
    }
  }
  for (const token of tokens) {
    const size = sizes.get(token.combatantId) ?? 1;
    const cell = candidates.find(cell => !occupied.some(other => footprintsOverlap({ ...cell, size }, other, target.map)) &&
      !routeBlocked(target.map, walls, [exit, cell], size));
    if (!cell) throw new Error('Рядом с выходом не хватает свободных клеток');
    occupied.push({ ...cell, size });
    exits.push({ ...token, ...cell });
  }
  return exits;
}
function eventActions(payload, state) {
  const templateId = typeof payload.templateId === 'string' && payload.templateId || null;
  const doorId = typeof payload.doorId === 'string' && payload.doorId || null;
  const trackId = typeof payload.trackId === 'string' && payload.trackId || null;
  const map = state.boards.find(board => board.id === payload.mapId);
  const cells = Array.isArray(payload.cells) ? payload.cells : [];
  if (templateId && (!state.library.some(item => item.id === templateId) || !cells.length || cells.length > 12 ||
      cells.some(cell => !validCell(cell, map?.map)) || new Set(cells.map(cell => `${cell.col},${cell.row}`)).size !== cells.length)) {
    throw new Error('Выбери заготовку и от 1 до 12 разных клеток с координатами от 0 до 2000');
  }
  if ((templateId || doorId) && !map) throw new Error('Выбери карту для действий');
  if (doorId && !map.terrain.some(item => item.id === doorId && item.kind === 'door')) throw new Error('Дверь не найдена на этой карте');
  if (trackId && !state.music.tracks.some(track => track.id === trackId)) throw new Error('Трек не найден');
  if (!templateId && !doorId && !trackId) return null;
  return { mapId: templateId || doorId ? map.id : null, templateId, cells: templateId ? cells.map(({ col, row }) => ({ col, row })) : [], doorId, trackId };
}
function canMoveToken(board, token, col, row, waypoints = [], size = 1) {
  return Array.isArray(waypoints) && waypoints.length <= 32 && validCell({ col, row }, board.map) && waypoints.every(cell => validCell(cell, board.map)) &&
    !routeBlocked(board.map, blockingWalls(board.terrain), [token, ...waypoints, { col, row }], size);
}
function moveToken(board, battle, token, destination, waypoints, size, changes) {
  const { col, row } = destination;
  if (battle.turn === token.combatantId) battle.movementUsed = (battle.movementUsed ?? 0) +
    Geometry.movementCost(board.map, [token, ...waypoints, destination], board.zones, size);
  const triggered = zoneEntries(board, token, destination, waypoints, size);
  if (triggered.length) {
    const once = new Set(triggered.filter(zone => zone.once).map(zone => zone.id));
    const doors = new Set(triggered.map(zone => zone.doorId).filter(Boolean));
    if (once.size) board.zones = board.zones.map(zone => once.has(zone.id) ? { ...zone, fired: true } : zone);
    if (doors.size) board.terrain = board.terrain.map(item =>
      item.kind === 'door' && !item.open && doors.has(item.id) ? { ...item, open: true } : item);
    if (changes) (changes.zones ??= []).push(...triggered);
  }
  return { ...token, col, row };
}
const explorationSight = new WeakMap();
const exploredSets = new WeakMap();
function updateExploration(state, board) {
  if (!board.fog.enabled) return;
  const walls = blockingWalls(board.terrain);
  const geometry = Geometry.gridGeometry(board.map);
  let cache = explorationSight.get(walls);
  if (cache?.geometry !== geometry) {
    cache = { geometry, byActor: new Map() };
    explorationSight.set(walls, cache);
  }
  const placed = new Map(board.tokens.filter(token => !token.hidden).map(token => [token.combatantId, token]));
  const nextSight = new Map();
  const previous = board.fog.explored;
  let explored = exploredSets.get(previous);
  let added;
  for (const actor of placedRoster(state.battles, board.tokens).actors) {
    const token = placed.get(actor.id);
    if (!token || !revealsFog(actor)) continue;
    const { col, row } = token;
    const size = TokenStyle.size(actor.tokenSize);
    const range = TokenStyle.vision(token.visionFeet ?? actor.visionFeet) / 5;
    const key = `${col},${row},${size},${range}`;
    const cached = cache.byActor.get(actor.id);
    const sight = cached?.key === key ? cached : { key, cells: visibleCells(board.map, [{ col, row, size, range }], walls) };
    nextSight.set(actor.id, sight);
  }
  // Keep the same discovery order when several origins reveal new cells together.
  for (const token of board.tokens) {
    const sight = nextSight.get(token.combatantId);
    if (!sight || token.hidden || sight.checked === previous) continue;
    if (!explored) {
      explored = new Set(previous);
      exploredSets.set(previous, explored);
    }
    for (const cell of sight.cells) {
      if (!explored.has(cell)) (added ??= new Set()).add(cell);
    }
  }
  cache.byActor = nextSight;
  if (added?.size) {
    board.fog.explored = [...explored, ...added].slice(-32000);
  }
  // An unchanged origin need not scan its visible cells again until a reset
  // or eviction. A different explored array (undo, import) invalidates this.
  if (!added || previous.length + added.size <= 32000) {
    for (const sight of nextSight.values()) sight.checked = board.fog.explored;
  } else {
    for (const sight of nextSight.values()) sight.checked = null;
  }
}
function mapSoundSettings(p, grid) {
  const asset = p.asset || null;
  if (asset && (typeof asset !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.mp3$/i.test(asset))) {
    throw new Error('Выбери MP3 из этой кампании');
  }
  const preset = asset ? null : text(p.preset, 64);
  if (!asset && !mapSoundPresets.has(preset)) throw new Error('Выбери звук');
  return { name: text(p.name, 80) || 'Звук', asset, preset, volume: clamp(Math.round(finite(p.volume, 65)), 0, 100),
    radius: clamp(finite(p.radius, grid * 4), 8, 8192), loop: p.loop === true, trigger: p.trigger === 'auto' ? 'auto' : 'manual' };
}
const terrainPoint = point => {
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw new Error('Укажи точку на карте');
  return { x: clamp(Math.round(point.x), 0, 512000), y: clamp(Math.round(point.y), 0, 512000) };
};
function replaceActive(entries, id, copy) {
  return entries.map(entry => entry.id === id ? copy(entry) : entry);
}
function advanceTurn(state, battle) {
  const order = battleOrder(battle, state.rules).map(actor => actor.id);
  if (!order.length) return;
  if (battle.turn && !battle.acted.includes(battle.turn)) battle.acted = [...battle.acted, battle.turn];
  const next = order.find(id => !battle.acted.includes(id));
  if (next) battle.turn = next;
  else {
    battle.round++;
    battle.acted = [];
    battle.turn = order[0];
    if (battle.combatants.some(actor => actor.durations && Object.keys(actor.durations).length)) {
      battle.combatants = battle.combatants.map(advanceConditions);
    }
  }
  battle.movementUsed = 0;
  if (state.rules.fieldList.some(field => field.reset)) {
    battle.combatants = replaceActive(battle.combatants, battle.turn, actor => RulesProfile.nextTurn(actor, state.rules));
  }
  const due = battle.events.filter(event => !event.fired && event.round <= battle.round);
  if (!due.length) return;
  const ids = new Set(due.map(event => event.id));
  battle.events = battle.events.map(event => ids.has(event.id) ? { ...event, fired: true } : event);
  const session = state.journal.sessions.find(entry => entry.id === state.journal.active);
  if (session) state.journal = { ...state.journal, sessions: replaceActive(state.journal.sessions, session.id, entry => ({
    ...entry, entries: [...entry.entries, ...due.map(event => journalEntry(`${battle.title} · Раунд ${event.round}. ${event.title}`, 'event'))]
  })) };
}
function copyForAction(state, type, p) {
  // Structural operations that touch several saved encounters still make a full transactional copy.
  const s = { ...state };
  if (/^(party:import$|journal:|workspace:|table:)/.test(type)) return s;
  if (type === 'map:remove') return { ...s, boards: [...state.boards] };
  if (type === 'battle:create' || type === 'battle:duplicate' || type === 'battle:remove') return { ...s, battles: [...state.battles] };
  if (type === 'battle:save') return { ...s, battles: replaceActive(state.battles, state.activeBattleId, b => ({ ...b })) };
  if (type === 'gallery:add') return { ...s, gallery: [...state.gallery] };
  if (type === 'gallery:rename') return { ...s, gallery: replaceActive(state.gallery, p.id, item => ({ ...item })) };
  if (type === 'bookmark:add') return { ...s, bookmarks: [...state.bookmarks] };
  if (type === 'library:save') return { ...s, library: [...state.library] };
  if (type === 'gallery:remove' || type === 'bookmark:remove' || type === 'library:remove') return s;
  if (type === 'library:deploy') {
    s.battles = replaceActive(state.battles, state.activeBattleId, b => ({ ...b, combatants: [...b.combatants] }));
    if (p.place === true) s.boards = replaceActive(state.boards, state.activeMapId, b => ({ ...b, tokens: [...b.tokens] }));
    return s;
  }
  if (type === 'map:floor-add' || type === 'map:create' || type === 'map:duplicate') {
    s.boards = [...state.boards];
    return s;
  }
  if (/^(combat:|combatant:)/.test(type)) {
    s.battles = replaceActive(state.battles, state.activeBattleId, battle => {
      const copy = { ...battle };
      if (['combatant:add', 'combatant:import', 'combatant:duplicate', 'combat:event-run'].includes(type)) copy.combatants = [...battle.combatants];
      if (['combatant:edit', 'combatant:hp', 'combatant:conditions', 'combat:initiative',
        'combatant:undo', 'combat:roll-initiative', 'combat:reset-initiative'].includes(type)) {
        const id = type === 'combatant:undo' ? battle.history.at(-1)?.id : p.id;
        copy.combatants = battle.combatants.map(c =>
          c.id === id || type === 'combat:reset-initiative' || type === 'combat:roll-initiative' && !p.id ? { ...c } : c);
      }
      if (['combatant:hp', 'combatant:edit', 'combatant:undo'].includes(type)) copy.history = [...battle.history];
      return copy;
    });
    return s;
  }
  if (['terrain:travel', 'map:select', 'battle:select'].includes(type)) return s;
  if (type.startsWith('scene:')) {
    if (type === 'scene:open') s.music = { ...state.music };
    if (type === 'scene:save') s.scenes = p.id
      ? replaceActive(state.scenes, p.id, scene => ({ ...scene })) : [...state.scenes];
    return s;
  }
  if (/^(token:|template:|terrain:|zone:|fog:|map:(draw|erase|pin|unpin|settings|image|save)$)/.test(type)) {
    s.boards = replaceActive(state.boards, state.activeMapId, board => {
      const copy = { ...board };
      if (type === 'token:add') copy.tokens = [...board.tokens];
      if (type === 'map:draw') copy.drawings = [...board.drawings];
      if (type === 'map:pin') copy.notePins = [...board.notePins];
      if (type === 'map:settings' || type === 'map:image') copy.map = { ...board.map };
      if (type === 'terrain:add') copy.terrain = [...board.terrain];
      if (type === 'terrain:edit-item' || type === 'terrain:door') copy.terrain = replaceActive(board.terrain, p.id, item => ({ ...item }));
      if (type === 'fog:enabled' || type === 'fog:reset') copy.fog = { ...board.fog };
      return copy;
    });
    if (type === 'token:move' || type === 'token:move-group') {
      const active = state.battles.find(entry => entry.id === state.activeBattleId);
      if (active.turn && (type === 'token:move' ? active.turn === p.id : Array.isArray(p.ids) && p.ids.includes(active.turn))) {
        s.battles = replaceActive(state.battles, active.id, battle => ({ ...battle }));
      }
    }
    return s;
  }
  if (type.startsWith('story:')) {
    s.story = { ...state.story };
    if (type === 'story:move' || type === 'story:save') {
      s.story.notes = p.id ? replaceActive(state.story.notes, p.id, note => ({ ...note })) : [...state.story.notes];
    }
    if (type === 'story:link') s.story.links = [...state.story.links];
    if (type === 'story:draw') s.story.strokes = [...state.story.strokes];
    return s;
  }
  if (type.startsWith('music:')) {
    s.music = { ...state.music };
    if (type === 'music:folder') s.music.folders = [...state.music.folders];
    if (type === 'music:add' || type === 'music:save-import') s.music.tracks = [...state.music.tracks];
    return s;
  }
  if (type.startsWith('layout:')) {
    s.layout = { ...state.layout, windows: { ...state.layout.windows }, preparation: { ...preparationSizes, ...state.layout.preparation } };
    return s;
  }
  const { journal, rules, rulesSaved, sites, customTables, adventureBook, ...rest } = state;
  return { ...structuredClone(rest), journal, rules, rulesSaved, sites, customTables, adventureBook };
}
function reducer(state, action, changes, preferences = {}) {
  const p = action.payload || {};
  const s = copyForAction(state, action.type, p);
  const battle = s.battles.find(entry => entry.id === s.activeBattleId);
  const board = s.boards.find(entry => entry.id === s.activeMapId);
  if (p.expectedBattleId && p.expectedBattleId !== battle.id &&
      /^(party:import$|scene:open$|combatant:|combat:|battle:(save|duplicate)|token:(add|move-group)|library:deploy)/.test(action.type)) {
    throw new Error('Бой переключился. Открой действие заново.');
  }
  if (p.expectedMapId && p.expectedMapId !== board.id &&
      /^(token:|template:|terrain:|zone:|fog:|map:(draw|erase|image|settings|save|duplicate|pin|unpin)|library:deploy)/.test(action.type)) {
    throw new Error('Карта переключилась. Открой действие заново.');
  }
  switch (action.type) {
    case 'workspace:rules':
      s.rules = RulesProfile.normalize(p);
      s.systemChosen = true;
      if (s.rules.custom) {
        s.rulesSaved = s.rules;
        const previous = s.systemProfiles ?? [];
        s.systemProfiles = [...previous.filter(item => item.id !== s.rules.id), s.rules].slice(-40);
      } else s.systemTables = { ...s.systemTables, [s.rules.id]: s.rules.tableIds };
      break;
    case 'workspace:sites':
      s.sites = normalizeSites(p);
      break;
    case 'table:save': {
      const previous = s.customTables ?? [];
      const existing = previous.find(item => item.id === p.id);
      if (p.id && !existing) throw new Error('Таблица уже удалена');
      if (!existing && previous.length >= 40) throw new Error('В кампании уже 40 своих таблиц');
      const table = readCustomTable({ ...p, id: existing?.id ?? randomUUID() });
      if (!table) throw new Error('Добавь хотя бы один результат');
      s.customTables = existing ? replaceActive(previous, table.id, () => table) : [...previous, table];
      if (changes) changes.tableId = table.id;
      break;
    }
    case 'table:remove':
      s.customTables = (s.customTables ?? []).filter(table => table.id !== p.id);
      break;
    case 'battle:create': {
      const next = newBattle(text(p.title) || 'Новый бой');
      s.battles.push(next);
      s.activeBattleId = next.id;
      break;
    }
    case 'battle:select': {
      const next = s.battles.find(entry => entry.id === p.id);
      if (!next) throw new Error('Бой не найден');
      s.activeBattleId = next.id;
      if (next.linkedMapId) s.activeMapId = next.linkedMapId;
      break;
    }
    case 'battle:save':
      battle.title = text(p.title) || battle.title;
      battle.linkedMapId = s.boards.some(entry => entry.id === p.linkedMapId) ? p.linkedMapId : null;
      break;
    case 'battle:duplicate': {
      const next = newBattle(text(p.title) || (battle.title + ' · копия'));
      next.linkedMapId = battle.linkedMapId;
      next.combatants = battle.combatants.map(c => copyCombatant(c));
      next.events = battle.events.map(event => ({ ...event, id: randomUUID(), fired: false, executed: false }));
      s.battles.push(next);
      s.activeBattleId = next.id;
      if (next.linkedMapId) s.activeMapId = next.linkedMapId;
      break;
    }
    case 'battle:remove': {
      const index = s.battles.findIndex(entry => entry.id === p.id);
      if (index < 0 || s.battles.length === 1) throw new Error('Оставь хотя бы один бой');
      const removed = s.battles.splice(index, 1)[0];
      s.scenes = s.scenes.map(scene => scene.battleId === removed.id ? { ...scene, battleId: null } : scene);
      const ids = new Set(removed.combatants.map(c => c.id));
      s.scenes = removeQueuedImages(s.scenes, 'portrait', ids);
      s.boards = s.boards.map(b => b.tokens.some(t => ids.has(t.combatantId))
        ? { ...b, tokens: b.tokens.filter(t => !ids.has(t.combatantId)) } : b);
      if (removed.id === s.activeBattleId) {
        const next = s.battles[Math.min(index, s.battles.length - 1)];
        s.activeBattleId = next.id;
        if (next.linkedMapId) s.activeMapId = next.linkedMapId;
      }
      break;
    }
    case 'map:create': {
      const next = newBoard(text(p.title) || 'Новая карта');
      next.fog.enabled = p.fog === true;
      if (p.image) {
        next.map.image = text(p.image, 100);
        next.map.grid = clamp(Math.round(finite(p.grid, 64)), 8, 512);
        if (p.wallPlan) next.terrain = require('./battlemap-walls.cjs').battlemapWalls(p.wallPlan, next.map.grid);
      }
      s.boards.push(next);
      s.activeMapId = next.id;
      break;
    }
    case 'map:select':
      if (!s.boards.some(entry => entry.id === p.id)) throw new Error('Карта не найдена');
      s.activeMapId = p.id;
      break;
    case 'map:floor-add': {
      const group = board.floorGroup ?? board.id;
      const floor = text(p.title, 60) || 'Новый этаж';
      const next = newBoard(floor);
      next.floorGroup = group;
      next.floor = floor;
      next.map = { ...next.map, grid: board.map.grid, gridType: board.map.gridType, gridEven: board.map.gridEven };
      next.fog = newFog(board.fog.enabled);
      if (!board.floorGroup) s.boards = replaceActive(s.boards, board.id, b => ({ ...b, floorGroup: group, floor: b.title }));
      s.boards.push(next);
      s.activeMapId = next.id;
      break;
    }
    case 'map:save':
      board.title = text(p.title) || board.title;
      if (board.floorGroup) board.floor = board.title;
      break;
    case 'map:duplicate': {
      const next = { ...newBoard(text(p.title) || (board.title + ' · копия')), map: { ...board.map },
        terrain: structuredClone(board.terrain), zones: board.zones.map(zone => ({ ...zone, fired: false })),
        drawings: structuredClone(board.drawings), templates: structuredClone(board.templates),
        notePins: structuredClone(board.notePins), fog: newFog(board.fog.enabled) };
      s.boards.push(next);
      s.activeMapId = next.id;
      break;
    }
    case 'map:remove': {
      const index = s.boards.findIndex(entry => entry.id === p.id);
      if (index < 0 || s.boards.length === 1) throw new Error('Оставь хотя бы одну карту');
      s.boards.splice(index, 1);
      const orphaned = item => item.kind === 'portal' && item.targetMapId === p.id;
      s.boards = s.boards.map(b => b.terrain.some(orphaned)
        ? { ...b, terrain: b.terrain.filter(item => !orphaned(item)) } : b);
      s.scenes = s.scenes.map(scene => scene.mapId === p.id ? { ...scene, mapId: null } : scene);
      s.battles = s.battles.map(entry => entry.linkedMapId === p.id ? { ...entry, linkedMapId: null } : entry);
      if (s.activeMapId === p.id) s.activeMapId = s.boards[Math.min(index, s.boards.length - 1)].id;
      break;
    }
    case 'scene:save': {
      const reference = (value, entries) => {
        if (!value) return null;
        if (!entries.some(entry => entry.id === value)) throw new Error('Элемент сцены уже удалён');
        return value;
      };
      const fields = { title: text(p.title) || 'Новая сцена',
        mapId: reference(p.mapId, s.boards), battleId: reference(p.battleId, s.battles),
        trackId: reference(p.trackId, s.music.tracks), noteId: reference(p.noteId, s.story.notes) };
      if (p.sound) {
        fields.sound = {
          loops: ambientIds.filter(id => Array.isArray(p.sound.loops) && p.sound.loops.includes(id)),
          ambientVolume: clamp(finite(p.sound.ambientVolume, 1), 0, 1),
          musicVolume: clamp(finite(p.sound.musicVolume, s.music.volume), 0, 1),
          loop: p.sound.loop === true
        };
      } else fields.sound = null;
      const scene = s.scenes.find(entry => entry.id === p.id);
      if (p.id && !scene) throw new Error('Сцена уже удалена');
      fields.showQueue = p.showQueue ? readShowQueue(p.showQueue, s) : scene?.showQueue ?? [];
      fields.ready = p.ready ? Object.fromEntries(['map', 'battle', 'music', 'notes'].map(key => [key, p.ready[key] === true])) : scene?.ready ?? {};
      if (scene) Object.assign(scene, fields);
      else s.scenes.push({ id: randomUUID(), ...fields });
      break;
    }
    case 'party:import':
      s.battles = importParty(s, p.party, battle.id);
      break;
    case 'scene:open': {
      const scene = s.scenes.find(entry => entry.id === p.id);
      if (!scene) throw new Error('Сцена уже удалена');
      if (scene.mapId && s.boards.some(entry => entry.id === scene.mapId)) s.activeMapId = scene.mapId;
      if (scene.battleId && s.battles.some(entry => entry.id === scene.battleId)) s.activeBattleId = scene.battleId;
      if (p.party) s.battles = importParty(s, p.party, s.activeBattleId, battle.id);
      const track = s.music.tracks.find(entry => entry.id === scene.trackId);
      s.music.current = track?.id ?? null;
      s.music.playing = !!track;
      s.music.reset = (s.music.reset || 0) + 1;
      if (scene.sound) {
        s.music.volume = scene.sound.musicVolume;
        s.music.loop = scene.sound.loop;
        s.music.fadeIn = s.music.reset;
      }
      break;
    }
    case 'scene:remove':
      s.scenes = s.scenes.filter(entry => entry.id !== p.id);
      break;
    case 'combatant:add': {
      const fields = { ...characterFields(p), ...characterSheet(p, s.rules) };
      battle.combatants.push(newCombatant(fields, clamp(Math.round(finite(p.hp, fields.maxHp)), 0, fields.maxHp)));
      break;
    }
    case 'combatant:import': {
      const fields = { ...characterFields({ ...p, role: 'player' }), ...characterSheet(p, s.rules) };
      const actor = newCombatant(fields, clamp(Math.round(finite(p.hp, fields.maxHp)), 0, fields.maxHp));
      battle.combatants.push(actor);
      break;
    }
    case 'library:save': {
      const index = s.library.findIndex(entry => entry.id === p.id);
      if (p.id && index < 0) throw new Error('Заготовка уже удалена');
      const previous = s.library[index];
      const entry = { ...previous, id: p.id || randomUUID(), ...characterFields(p), ...characterSheet(p, s.rules, previous) };
      if (index < 0) s.library.push(entry);
      else s.library[index] = entry;
      break;
    }
    case 'library:remove':
      s.library = s.library.filter(entry => entry.id !== p.id);
      break;
    case 'library:deploy': {
      const entry = s.library.find(item => item.id === p.id);
      if (!entry) throw new Error('Заготовка уже удалена');
      const actor = newCombatant(entry);
      if (p.place === true) placeNewToken(s, board, actor, p, preferences);
      battle.combatants.push(actor);
      break;
    }
    case 'combatant:duplicate': {
      const c = battle.combatants.find(c => c.id === p.id); if (!c) break;
      battle.combatants.push(copyCombatant(c, `${c.name} · копия`)); break;
    }
    case 'combatant:edit': {
      const c = battle.combatants.find(c => c.id === p.id);
      if (!c) throw new Error('Участник уже удалён');
      const maxHp = clamp(Math.round(finite(p.maxHp, c.maxHp)), 1, 999999);
      const hp = clamp(Math.round(finite(p.hp, c.hp)), 0, maxHp);
      const bonus = initiativeBonus(p.initiativeBonus, c.initiativeBonus ?? 0);
      if (hp !== c.hp || maxHp !== c.maxHp) rememberHealth(battle, c);
      Object.assign(c, {
        name: text(p.name) || c.name,
        image: 'image' in p ? text(p.image, 100) || null : c.image,
        movementSound: moveSound(p.movementSound, moveSound(c.movementSound)),
        tokenSize: TokenStyle.size(p.tokenSize ?? c.tokenSize),
        ...('tokenFrame' in p ? frameChoice({ tokenFrame: p.tokenFrame }) : {}),
        visionFeet: TokenStyle.vision(p.visionFeet ?? c.visionFeet),
        initiativeBonus: bonus, role: 'role' in p ? roleOf(p.role) : roleOf(c.role),
        hp, maxHp, ...resourceFields(p, c), ...characterSheet(p, s.rules, c)
      });
      break;
    }
    case 'combatant:remove':
      s.scenes = removeQueuedImages(s.scenes, 'portrait', new Set([p.id]));
      battle.combatants = battle.combatants.filter(c => c.id !== p.id);
      s.boards = s.boards.map(savedBoard => savedBoard.tokens.some(t => t.combatantId === p.id)
        ? { ...savedBoard, tokens: savedBoard.tokens.filter(t => t.combatantId !== p.id) } : savedBoard);
      battle.history = battle.history.filter(entry => entry.id !== p.id);
      battle.acted = battle.acted.filter(id => id !== p.id);
      if (battle.manualOrder) battle.manualOrder = battle.manualOrder.filter(id => id !== p.id);
      if (battle.turn === p.id) {
        battle.turn = null;
        battle.movementUsed = 0;
        if (!battle.combatants.length) battle.round = 1;
        else if (s.rules.initiative !== 'none') advanceTurn(s, battle);
      }
      break;
    case 'combatant:hp': {
      const c = battle.combatants.find(c => c.id === p.id); if (!c) break;
      const next = hpValue(c.hp, c.maxHp, p.expression);
      if (next !== c.hp) { rememberHealth(battle, c); c.hp = next; }
      break;
    }
    case 'combatant:undo': {
      const previous = battle.history.pop();
      const c = previous && battle.combatants.find(c => c.id === previous.id);
      if (c) {
        c.maxHp = previous.maxHp ?? c.maxHp;
        c.hp = clamp(previous.hp, 0, c.maxHp);
      }
      break;
    }
    case 'combatant:conditions': {
      const c = battle.combatants.find(c => c.id === p.id);
      if (!c) throw new Error('Участник уже удалён');
      const manual = s.rules.dnd ? MANUAL_IDS : new Set(s.rules.conditions.map(entry => entry.id));
      const untouched = (c.conditions ?? []).filter(id => !manual.has(id));
      const requested = Array.isArray(p.conditions) ? p.conditions.filter(id => manual.has(id)) : [];
      c.conditions = [...new Set([...untouched, ...requested])];
      if (s.rules.dnd) c.exhaustion = clamp(Math.round(finite(p.exhaustion, 0)), 0, 6);
      const retain = Object.fromEntries([...untouched, ...(!s.rules.dnd ? ['exhaustion'] : [])]
        .map(id => [id, c.durations?.[id]]));
      c.durations = conditionDurations(c, { ...(p.durations ?? c.durations), ...retain });
      break;
    }
    case 'combat:roll-initiative': {
      if (s.rules.initiative !== 'd20') throw new Error('В этом профиле используется другой порядок ходов');
      if (p.role && p.role !== 'enemy') throw new Error('Бросок доступен только за противников');
      const candidates = battle.combatants.filter(c => roleOf(c.role) === 'enemy' && (!p.id || c.id === p.id));
      if (!candidates.length) throw new Error('Нет участников для броска');
      for (const c of candidates) {
        const die = randomInt(1, 21), bonus = c.initiativeBonus ?? 0;
        c.initiative = die + bonus;
        c.initiativeRoll = { die, bonus };
      }
      break;
    }
    case 'combat:initiative': {
      const c = battle.combatants.find(c => c.id === p.id);
      if (!c) throw new Error('Участник не найден');
      const number = p.value === null ? null : Number(p.value);
      if (number !== null && (!Number.isInteger(number) || number < -100 || number > 1000)) {
        throw new Error('Введите целое число от −100 до 1000');
      }
      c.initiative = number;
      c.initiativeRoll = null;
      break;
    }
    case 'combat:move': {
      const ids = battleOrder(battle, s.rules).map(c => c.id);
      const index = ids.indexOf(p.id);
      if (index === -1 || ![-1, 1].includes(p.delta)) break;
      const position = index + p.delta;
      if (position < 0 || position >= ids.length) break;
      [ids[index], ids[position]] = [ids[position], ids[index]];
      battle.manualOrder = ids;
      break;
    }
    case 'combat:sort':
      battle.manualOrder = null;
      break;
    case 'combat:reset-initiative':
      for (const c of battle.combatants) {
        c.initiative = null;
        c.initiativeRoll = null;
      }
      battle.manualOrder = null;
      battle.round = 1;
      battle.turn = null;
      battle.movementUsed = 0;
      battle.acted = [];
      if (battle.events.some(event => event.fired || event.executed)) {
        battle.events = battle.events.map(event => ({ ...event, fired: false, executed: false }));
      }
      break;
    case 'combat:event-save': {
      const label = text(p.title, 240), round = Number(p.round);
      if (!label || !Number.isInteger(round) || round < 1 || round > 9999) throw new Error('Укажи текст и номер раунда от 1 до 9999');
      const existing = p.id && battle.events.find(item => item.id === p.id);
      if (p.id && !existing) throw new Error('Событие уже удалено');
      if (!existing && battle.events.length >= 100) throw new Error('В одном бою помещается до 100 событий');
      const actions = eventActions(p.actions || {}, s);
      const keepsRound = existing?.round === round;
      const item = { id: existing?.id ?? randomUUID(), title: label, round, actions,
        fired: Boolean(keepsRound && existing.fired), executed: Boolean(keepsRound && existing.executed) };
      battle.events = existing ? replaceActive(battle.events, item.id, () => item) : [...battle.events, item];
      break;
    }
    case 'combat:event-remove':
      battle.events = battle.events.filter(event => event.id !== p.id);
      break;
    case 'combat:event-delay': {
      const event = battle.events.find(item => item.id === p.id);
      if (!event || !event.fired || event.executed || !event.actions || battle.round >= 9999) throw new Error('Событие нельзя отложить');
      battle.events = replaceActive(battle.events, event.id, item => ({ ...item, round: battle.round + 1, fired: false }));
      break;
    }
    case 'combat:event-run': {
      const event = battle.events.find(item => item.id === p.id);
      if (!event?.actions || !event.fired || event.executed) throw new Error('Событие ещё не готово или уже запущено');
      const actions = eventActions(event.actions, s);
      if (!actions) throw new Error('У события нет действий');
      if (actions.mapId && actions.mapId !== board.id) throw new Error('Открой карту, выбранную для этого события');
      if (actions.mapId) {
        const target = { ...board, tokens: [...board.tokens] };
        if (actions.templateId) {
          const entry = s.library.find(item => item.id === actions.templateId);
          const sizes = tokenSizes(s);
          for (const cell of actions.cells) {
            const actor = newCombatant(entry);
            const size = TokenStyle.size(actor.tokenSize);
            placeNewToken(s, target, actor, cell, preferences, sizes);
            sizes.set(actor.id, size);
            battle.combatants.push(actor);
          }
        }
        if (actions.doorId) target.terrain = replaceActive(board.terrain, actions.doorId, item => ({ ...item, open: true }));
        s.boards = replaceActive(s.boards, target.id, () => target);
      }
      if (actions.trackId) s.music = { ...s.music, current: actions.trackId, playing: true };
      battle.events = replaceActive(battle.events, event.id, item => ({ ...item, executed: true }));
      break;
    }
    case 'combat:end':
      battle.turn = null;
      battle.movementUsed = 0;
      battle.round = 1;
      battle.acted = [];
      break;
    case 'combat:next':
      if (s.rules.initiative === 'none') throw new Error('Очередь отключена в правилах кампании');
      advanceTurn(s, battle);
      break;
    case 'journal:session': {
      const title = text(p.title);
      if (!title) throw new Error('Укажи название сессии');
      const session = { id: randomUUID(), title, date: new Date().toISOString(), entries: [] };
      s.journal = { active: session.id, sessions: [session, ...s.journal.sessions] };
      break;
    }
    case 'journal:activate':
      if (p.id !== null && !s.journal.sessions.some(entry => entry.id === p.id)) throw new Error('Сессия не найдена');
      s.journal = { ...s.journal, active: p.id };
      break;
    case 'journal:save':
    case 'journal:remove': {
      const session = s.journal.sessions.find(entry => entry.id === p.sessionId);
      if (!session) throw new Error('Сессия не найдена');
      const body = text(p.body, 5000);
      if (action.type === 'journal:save' && !body) throw new Error('Введи текст записи');
      const previous = p.id && session.entries.find(entry => entry.id === p.id);
      if (p.id && (!previous || previous.kind === 'event')) throw new Error('Запись недоступна для изменения');
      const entries = action.type === 'journal:remove' ? session.entries.filter(entry => entry.id !== p.id)
        : previous ? replaceActive(session.entries, p.id, entry => ({ ...entry, body }))
          : [...session.entries, journalEntry(body)];
      s.journal = { ...s.journal, sessions: replaceActive(s.journal.sessions, session.id, entry => ({ ...entry, entries })) };
      break;
    }
    case 'token:add': {
      const actor = battle.combatants.find(c => c.id === p.id);
      if (!actor) throw new Error('Участник уже удалён');
      placeNewToken(s, board, actor, p, preferences);
      break;
    }
    case 'token:move': {
      const t = board.tokens.find(t => t.combatantId === p.id);
      if (t) {
        const free = board.map.gridType === 'free';
        const col = free ? finite(p.col, t.col) : cellIndex(finite(p.col, t.col));
        const row = free ? finite(p.row, t.row) : cellIndex(finite(p.row, t.row));
        const size = placedRoster(state.battles, board.tokens).sizes.get(p.id) ?? 1;
        if (!canMoveToken(board, t, col, row, p.waypoints, size)) throw new Error('Проход перекрыт');
        const moved = moveToken(board, battle, t, { col, row }, p.waypoints ?? [], size, changes);
        board.tokens = board.tokens.map(token => token === t ? moved : token);
      }
      break;
    }
    case 'token:move-group': {
      if (!Array.isArray(p.ids) || !p.ids.includes(p.anchor) || !validCell(p, board.map)) throw new Error('Выбери жетоны и точку на карте');
      const sizes = placedRoster(state.battles, board.tokens).sizes, ids = new Set(p.ids);
      const tokens = board.tokens.map(token => ({ ...token, size: sizes.get(token.combatantId) ?? 1 }));
      const destinations = new Map(Geometry.groupMove(board.map, blockingWalls(board.terrain), tokens, ids, p.anchor, p)
        .map(cell => [cell.id, cell]));
      if (changes) changes.blocked = [...destinations.values()].filter(cell => cell.blocked).length;
      board.tokens = board.tokens.map(token => {
        const cell = destinations.get(token.combatantId);
        if (!cell || cell.col === token.col && cell.row === token.row) return token;
        return moveToken(board, battle, token, cell, [], sizes.get(token.combatantId) ?? 1, changes);
      });
      break;
    }
    case 'token:effect': {
      if (!Array.isArray(p.ids)) throw new Error('Выбери жетоны');
      const manual = s.rules.dnd ? MANUAL_IDS : new Set(s.rules.conditions.map(entry => entry.id));
      if (!manual.has(p.effect) || !['add', 'remove'].includes(p.mode)) throw new Error('Выбери состояние');
      const ids = new Set(p.ids), placed = new Set(board.tokens.filter(token => ids.has(token.combatantId)).map(token => token.combatantId));
      s.battles = s.battles.map(entry => {
        if (!entry.combatants.some(actor => placed.has(actor.id))) return entry;
        return { ...entry, combatants: entry.combatants.map(actor => {
          if (!placed.has(actor.id)) return actor;
          const conditions = (actor.conditions ?? []).filter(id => id !== p.effect);
          if (p.mode === 'add') conditions.push(p.effect);
          const next = { ...actor, conditions };
          next.durations = conditionDurations(next, { ...actor.durations, [p.effect]: p.mode === 'add' ? p.rounds : undefined });
          if (changes && p.mode === 'add' && !actor.conditions?.includes(p.effect)) changes.effect = p.effect;
          return next;
        }) };
      });
      break;
    }
    case 'zone:save': {
      const previous = p.id ? board.zones.find(zone => zone.id === p.id) : null;
      if (p.id && !previous) throw new Error('Зона уже удалена');
      if (!previous && board.zones.length >= 100) throw new Error('На карте уже 100 зон');
      const zone = readZone({ ...p, id: previous?.id, fired: previous?.fired && p.rearm !== true });
      if (!zone) throw new Error('Область слишком маленькая');
      if (zone.doorId && !board.terrain.some(item => item.kind === 'door' && item.id === zone.doorId)) {
        throw new Error('Дверь этой зоны не найдена на карте');
      }
      board.zones = previous ? replaceActive(board.zones, previous.id, () => zone) : [...board.zones, zone];
      break;
    }
    case 'zone:remove':
      board.zones = board.zones.filter(zone => zone.id !== p.id);
      break;
    case 'token:visibility': {
      const ids = new Set(Array.isArray(p.ids) ? p.ids : [p.id]);
      board.tokens = board.tokens.map(token => ids.has(token.combatantId) && Boolean(token.hidden) !== p.hidden
        ? { ...token, hidden: p.hidden === true } : token);
      break;
    }
    case 'token:remove': board.tokens = board.tokens.filter(t => t.combatantId !== p.id); break;
    case 'token:settings': {
      const selected = new Set(Array.isArray(p.ids) ? p.ids : [p.id]);
      if (!board.tokens.some(token => selected.has(token.combatantId))) throw new Error('Токены уже сняты с карты');
      const labels = tokenLabelFields(p), height = Number.isFinite(p.elevation), vision = 'visionFeet' in p;
      if (!labels.length && !height && !vision) break;
      board.tokens = board.tokens.map(token => {
        if (!selected.has(token.combatantId)) return token;
        const next = { ...token };
        if (height) next.elevation = TokenStyle.elevation(p.elevation +
          (p.heightMode === 'relative' ? TokenStyle.elevation(token.elevation) : 0));
        if (p.visionFeet === null) delete next.visionFeet;
        else if (vision) next.visionFeet = TokenStyle.vision(p.visionFeet);
        return setTokenLabels(next, labels);
      });
      break;
    }
    case 'template:edit':
    case 'template:add': {
      if (!['line', 'circle', 'square', 'cone'].includes(p.kind)) throw new Error('Выбери форму шаблона');
      const previous = action.type === 'template:edit' ? board.templates.find(template => template.id === p.id) : null;
      if (action.type === 'template:edit' && !previous) throw new Error('Шаблон уже удалён');
      if (!previous && board.templates.length >= 100) throw new Error('На карте уже 100 шаблонов');
      const point = terrainPoint(p);
      const angle = finite(p.angle, 0) % (2 * Math.PI);
      const feet = clamp(finite(p.feet, 15), .01, 500);
      const end = p.kind === 'line' && p.end ? terrainPoint(p.end) : null;
      const template = { id: previous?.id ?? randomUUID(), ...point, kind: p.kind, angle, feet, end };
      if (/^#[0-9a-f]{6}$/i.test(p.color)) template.color = p.color;
      board.templates = previous ? replaceActive(board.templates, previous.id, () => template) : [...board.templates, template];
      break;
    }
    case 'template:remove':
      board.templates = board.templates.filter(template => template.id !== p.id);
      break;
    case 'terrain:add': {
      if (p.kind === 'sound') {
        if (board.terrain.filter(item => item.kind === 'sound').length >= 24) throw new Error('На карте уже 24 источника звука');
        board.terrain.push({ id: randomUUID(), kind: 'sound', a: terrainPoint(p.a), ...mapSoundSettings(p, board.map.grid) });
        break;
      }
      if (!['wall', 'door', 'window', 'light', 'item', 'portal'].includes(p.kind)) throw new Error('Выбери инструмент карты');
      const light = p.kind === 'light';
      if (board.terrain.filter(item => item.kind !== 'sound' && (item.kind === 'light') === light).length >= (light ? 24 : 400)) {
        throw new Error('На карте слишком много объектов этого типа');
      }
      const a = terrainPoint(p.a);
      if (p.kind === 'portal') {
        const target = s.boards.find(entry => entry.id === p.targetMapId && entry.id !== board.id);
        if (!target) throw new Error('Выбери другую карту');
        if (!validCell(p.exit, target.map)) throw new Error('Укажи точку выхода на карте');
        board.terrain.push({ id: randomUUID(), kind: 'portal', a, name: text(p.name) || 'Переход',
          targetMapId: p.targetMapId, exit: { col: p.exit.col, row: p.exit.row } });
      } else if (p.kind === 'item') {
        board.terrain.push({ id: randomUUID(), kind: 'item', a, name: text(p.name) || 'Предмет', image: text(p.image, 100) || null });
      } else if (!light) {
        const b = terrainPoint(p.b);
        if (distanceToSegment(a, b, b) < 2) throw new Error('Нарисуй отрезок между двумя точками');
        board.terrain.push({ id: randomUUID(), kind: p.kind, a, b, open: false });
      } else {
        board.terrain.push({ id: randomUUID(), kind: 'light', a, radius: clamp(finite(p.radius, board.map.grid * 3), 8, 8192),
          ...MapLighting.style(p) });
      }
      break;
    }
    case 'terrain:travel': {
      const portal = board.terrain.find(entry => entry.kind === 'portal' && entry.id === p.id);
      const target = portal && s.boards.find(entry => entry.id === portal.targetMapId && entry.id !== board.id);
      if (!target) throw new Error('Карта назначения недоступна');
      const available = new Set(board.tokens.map(token => token.combatantId));
      const ids = Array.isArray(p.ids) ? [...new Set(p.ids)] : [];
      if (ids.length > 100 || ids.some(id => !available.has(id))) throw new Error('Состав жетонов изменился');
      const moving = new Set(ids);
      const arrivals = portalCells(target, portal.exit, ids.map(id => board.tokens.find(token => token.combatantId === id)), tokenSizes(s));
      s.boards = s.boards.map(entry => {
        if (entry === board && ids.length) return { ...entry, tokens: entry.tokens.filter(token => !moving.has(token.combatantId)) };
        if (entry === target && ids.length) return { ...entry, tokens: [...entry.tokens.filter(token => !moving.has(token.combatantId)), ...arrivals] };
        return entry;
      });
      s.activeMapId = target.id;
      break;
    }
    case 'terrain:edit-sound': {
      const source = board.terrain.find(item => item.kind === 'sound' && item.id === p.id);
      if (!source) throw new Error('Источник звука уже удалён');
      const options = mapSoundSettings({ ...source, ...p }, board.map.grid);
      board.terrain = replaceActive(board.terrain, source.id, item => ({ ...item, ...options }));
      break;
    }
    case 'terrain:edit-light': {
      const source = board.terrain.find(item => item.kind === 'light' && item.id === p.id);
      if (!source) throw new Error('Источник света уже удалён');
      const radius = Number.isFinite(p.radius) ? clamp(p.radius, 8, 8192) : source.radius;
      const style = MapLighting.style(p, MapLighting.style(source));
      board.terrain = replaceActive(board.terrain, source.id, item => ({ ...item, radius, ...style }));
      break;
    }
    case 'terrain:edit-item': {
      const item = board.terrain.find(object => object.id === p.id && object.kind === 'item');
      if (!item) throw new Error('Предмет уже удалён');
      item.name = text(p.name) || item.name;
      item.image = text(p.image, 100) || null;
      break;
    }
    case 'terrain:edit-portal': {
      if (!board.terrain.some(item => item.kind === 'portal' && item.id === p.id)) throw new Error('Переход уже удалён');
      const target = s.boards.find(entry => entry.id === p.targetMapId && entry.id !== board.id);
      if (!target) throw new Error('Выбери другую карту');
      if (!validCell(p.exit, target.map)) throw new Error('Укажи точку выхода на карте');
      board.terrain = replaceActive(board.terrain, p.id, item => ({ ...item, name: text(p.name) || 'Переход',
        targetMapId: p.targetMapId, exit: { col: p.exit.col, row: p.exit.row } }));
      break;
    }
    case 'terrain:door': {
      const door = board.terrain.find(item => item.id === p.id && item.kind === 'door');
      if (door) door.open = !door.open;
      break;
    }
    case 'terrain:remove':
      board.terrain = board.terrain.filter(item => item.id !== p.id);
      break;
    case 'map:draw': {
      if (board.drawings.length >= 500) throw new Error('На карте слишком много линий');
      if (!Array.isArray(p.points) || !p.points.length || p.points.length > 2000) throw new Error('Проведи линию на карте');
      board.drawings.push({
        id: randomUUID(), points: p.points.map(terrainPoint),
        color: /^#[a-f0-9]{6}$/i.test(p.color) ? p.color : '#ffd18e',
        width: clamp(finite(p.width, 6), 1, 32)
      });
      break;
    }
    case 'map:erase':
      board.drawings = board.drawings.filter(stroke => stroke.id !== p.id);
      break;
    case 'map:pin':
      if (!s.story.notes.some(note => note.id === p.noteId)) throw new Error('Заметка уже удалена');
      if (board.notePins.length >= 500) throw new Error('На карте слишком много заметок');
      board.notePins.push({ id: randomUUID(), noteId: p.noteId, ...terrainPoint(p), ...(text(p.title, 80) ? { title: text(p.title, 80) } : {}) });
      break;
    case 'map:unpin':
      board.notePins = board.notePins.filter(pin => pin.id !== p.id);
      break;
    case 'fog:enabled':
      board.fog.enabled = p.enabled === true;
      break;
    case 'fog:reset':
      board.fog.explored = [];
      break;
    case 'map:settings':
      for (const [key, min, max] of [['grid', 16, 512], ['offsetX', -512, 512], ['offsetY', -512, 512], ['opacity', 0, 1], ['zoom', 0.01, 24]])
        if (key in p) board.map[key] = clamp(finite(p[key], board.map[key]), min, max);
      if (typeof p.visible === 'boolean') board.map.visible = p.visible;
      if (typeof p.playerGrid === 'boolean') board.map.playerGrid = p.playerGrid;
      if (['always', 'hover', 'off'].includes(p.tokenNames)) board.map.tokenNames = p.tokenNames;
      if (Number.isFinite(p.tokenNameSize)) board.map.tokenNameSize = clamp(Math.round(p.tokenNameSize), 9, 26);
      if (Number.isFinite(p.playerNameMin)) board.map.playerNameMin = TokenStyle.playerNameMin(p.playerNameMin);
      if (p.playerOutline === TokenStyle.playerOutline(p.playerOutline)) board.map.playerOutline = p.playerOutline;
      if (nameColorHex(p.playerOutlineColor)) board.map.playerOutlineColor = nameColorHex(p.playerOutlineColor);
      if (typeof p.playerHealth === 'boolean') board.map.playerHealth = p.playerHealth;
      if (['fit', 'fill', 'follow'].includes(p.playerFit)) board.map.playerFit = p.playerFit;
      if ([null, 0, 90, 180, 270].includes(p.playerRotation)) board.map.playerRotation = p.playerRotation;
      if (['equal', 'alternating'].includes(p.diagonals)) board.map.diagonals = p.diagonals;
      if (Object.hasOwn(Geometry.gridTypes, p.gridType)) board.map.gridType = p.gridType;
      if (typeof p.gridEven === 'boolean') board.map.gridEven = p.gridEven;
      if ([0, 90, 180, 270].includes(p.rotation)) board.map.rotation = p.rotation;
      if (/^#[0-9a-f]{6}$/i.test(p.color)) board.map.color = p.color;
      {
        const before = state.boards.find(item => item.id === board.id).map;
        if ((board.map.gridType ?? 'square') === (before.gridType ?? 'square') && !!board.map.gridEven === !!before.gridEven) break;
        const sizes = tokenSizes(s);
        const old = board.tokens;
        board.tokens = [];
        for (const token of old) {
          const size = sizes.get(token.combatantId) ?? 1;
          const point = Geometry.tokenCenter(before, { ...token, size });
          const shift = (board.map.gridType ?? 'square') === 'square' ? (Math.max(1, size) - 1) * board.map.grid / 2 : 0;
          const cell = Geometry.cellAt(board.map, point.x - shift, point.y - shift);
          const collision = board.tokens.some(other => footprintsOverlap({ ...cell, size }, { ...other, size: sizes.get(other.combatantId) }, board.map));
          placeToken(board, token.combatantId, collision ? {} : cell, sizes, size);
          const position = board.tokens.at(-1);
          Object.assign(position, token, { col: position.col, row: position.row });
        }
      }
      break;
    case 'map:image': board.map.image = text(p.image, 100) || null; break;
    case 'gallery:add':
      s.gallery.unshift({ id: randomUUID(), image: p.image, title: text(p.title) || 'Иллюстрация' });
      break;
    case 'gallery:rename': {
      const item = s.gallery.find(entry => entry.id === p.id);
      if (item && text(p.title)) item.title = text(p.title);
      break;
    }
    case 'gallery:remove':
      s.gallery = s.gallery.filter(item => item.id !== p.id);
      s.scenes = removeQueuedImages(s.scenes, 'gallery', new Set([p.id]));
      break;
    case 'story:save': {
      const fields = { title: text(p.title) || 'Без названия', body: String(p.body ?? '').slice(0, 20000) };
      if ('color' in p) fields.color = /^#[a-f0-9]{6}$/i.test(p.color) ? p.color : null;
      if ('icon' in p) fields.icon = p.icon ? RulesProfile.icon(p.icon) : null;
      if (p.kind === 'text') {
        fields.body = fields.body.trim();
        if (!fields.body) throw new Error('Введите текст');
        fields.kind = 'text';
        fields.title = text(fields.body.split('\n')[0]);
      }
      if ('images' in p) fields.images = [...new Set(p.images)].slice(0, 12);
      if (p.id) {
        const note = s.story.notes.find(item => item.id === p.id);
        if (!note) throw new Error('Заметка уже удалена');
        Object.assign(note, fields);
      } else {
        const occupied = new Set(s.story.notes.map(note => Math.floor(note.y / 180)));
        let line = 0;
        while (occupied.has(line)) line++;
        s.story.notes.push({ id: randomUUID(), ...fields, x: storyCoordinate(p.x ?? 16), y: storyCoordinate(p.y ?? line * 180 + 16) });
      }
      break;
    }
    case 'story:move': {
      const note = s.story.notes.find(item => item.id === p.id);
      if (note) Object.assign(note, { x: storyCoordinate(p.x), y: storyCoordinate(p.y) });
      break;
    }
    case 'story:remove':
      s.story.notes = s.story.notes.filter(note => note.id !== p.id);
      s.story.links = s.story.links.filter(link => link.from !== p.id && link.to !== p.id);
      s.boards = s.boards.map(b => b.notePins.some(pin => pin.noteId === p.id)
        ? { ...b, notePins: b.notePins.filter(pin => pin.noteId !== p.id) } : b);
      s.scenes = s.scenes.map(scene => scene.noteId === p.id ? { ...scene, noteId: null } : scene);
      break;
    case 'story:link': {
      const { from, to } = p;
      if (from === to || !s.story.notes.some(note => note.id === from) || !s.story.notes.some(note => note.id === to)) {
        throw new Error('Выбери две разные заметки');
      }
      if (!s.story.links.some(link => link.from === from && link.to === to || link.from === to && link.to === from)) {
        s.story.links.push({ id: randomUUID(), from, to });
      }
      break;
    }
    case 'story:unlink':
      s.story.links = s.story.links.filter(link => link.id !== p.id);
      break;
    case 'story:draw': {
      const points = Array.isArray(p.points) ? p.points.slice(0, 2000)
        .filter(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))
        .map(point => point.map(storyCoordinate)) : [];
      if (points.length) s.story.strokes.push({ id: randomUUID(), points,
        color: /^#[a-f0-9]{6}$/i.test(p.color) ? p.color : '#dfad77', width: clamp(finite(p.width, 3), 1, 18) });
      break;
    }
    case 'story:erase': {
      const ids = new Set(Array.isArray(p.ids) ? p.ids : []);
      s.story.strokes = s.story.strokes.filter(stroke => !ids.has(stroke.id));
      break;
    }
    case 'bookmark:add':
      if (!s.bookmarks.some(item => item.url === p.url)) {
        s.bookmarks.unshift({ id: randomUUID(), title: text(p.title) || p.url, url: p.url, tab: p.tab });
        s.bookmarks = s.bookmarks.slice(0, 150);
      }
      break;
    case 'bookmark:remove':
      s.bookmarks = s.bookmarks.filter(item => item.id !== p.id);
      break;
    case 'music:folder': {
      const name = text(p.name, 50); if (name && !s.music.folders.includes(name)) s.music.folders.push(name); break;
    }
    case 'music:add':
      s.music.tracks.push({ id: randomUUID(), title: text(p.title) || 'Без названия', asset: text(p.asset, 100), folder: s.music.folders.includes(p.folder) ? p.folder : 'Общее', source: text(p.source, 300) }); break;
    case 'music:save-import': {
      const asset = text(p.asset, 100);
      const folder = s.music.folders.includes(p.folder) ? p.folder : 'Общее';
      const quality = [128, 192, 320].includes(p.bitrate) ? { bitrate: p.bitrate } : {};
      if (p.previousAsset) {
        s.music.tracks = s.music.tracks.map(track => track.asset === p.previousAsset ? { ...track, ...quality, asset } : track);
      }
      if (!s.music.tracks.some(track => track.asset === asset && track.folder === folder)) {
        s.music.tracks.push({ id: randomUUID(), title: text(p.title), asset, folder, source: text(p.source, 300), ...quality });
      }
      break;
    }
    case 'music:rename': {
      const title = text(p.title);
      if (!title) throw new Error('Введи название трека');
      s.music.tracks = replaceActive(s.music.tracks, p.id, track => ({ ...track, title }));
      break;
    }
    case 'music:move': {
      if (s.music.folders.includes(p.folder)) {
        s.music.tracks = replaceActive(s.music.tracks, p.id, track => ({ ...track, folder: p.folder }));
      }
      break;
    }
    case 'music:remove':
      s.music.tracks = s.music.tracks.filter(t => t.id !== p.id);
      if (s.scenes.some(scene => scene.trackId === p.id)) {
        s.scenes = s.scenes.map(scene => scene.trackId === p.id ? { ...scene, trackId: null } : scene);
      }
      if (s.battles.some(entry => entry.events.some(event => event.actions?.trackId === p.id))) {
        s.battles = s.battles.map(entry => {
          if (!entry.events.some(event => event.actions?.trackId === p.id)) return entry;
          const events = entry.events.map(event => {
            if (event.actions?.trackId !== p.id) return event;
            const actions = { ...event.actions, trackId: null };
            return { ...event, actions: actions.templateId || actions.doorId ? actions : null };
          });
          return { ...entry, events };
        });
      }
      if (s.music.current === p.id) { s.music.current = null; s.music.playing = false; } break;
    case 'music:play':
      if (s.music.tracks.some(t => t.id === p.id)) { s.music.current = p.id; s.music.playing = true; } break;
    case 'music:settings':
      if (typeof p.playing === 'boolean') s.music.playing = p.playing;
      if (typeof p.loop === 'boolean') s.music.loop = p.loop;
      if ('volume' in p) s.music.volume = clamp(finite(p.volume, 0.55), 0, 1); break;
    case 'music:stop': s.music.playing = false; s.music.reset = (s.music.reset || 0) + 1; break;
    case 'layout:mode':
      if (!['game', 'preparation'].includes(p.mode)) throw new Error('Неизвестная раскладка');
      s.layout.mode = p.mode;
      break;
    case 'layout:settings': {
      const preparation = (p.mode ?? s.layout.mode) === 'preparation';
      const size = preparation ? s.layout.preparation : s.layout;
      if ('left' in p) size.left = clamp(finite(p.left, size.left), 18, 45);
      if ('middle' in p || 'left' in p) size.middle = clamp(finite(p.middle, size.middle), 18, 82 - size.left);
      if ('top' in p) size.top = clamp(finite(p.top, size.top), 25, 75);
      break;
    }
    case 'layout:window':
      if (['combat', 'music', 'map', 'info', 'characters'].includes(p.id)) s.layout.windows[p.id] = p.bounds || null; break;
    default: throw new Error('Неизвестная команда');
  }
  const beforeBoard = state.boards.find(item => item.id === state.activeMapId);
  const gridChanged = action.type === 'map:settings' &&
    Geometry.gridGeometry(board.map) !== Geometry.gridGeometry(beforeBoard.map);
  if (action.type === 'map:image' || gridChanged) board.fog = { ...board.fog, explored: [] };
  let visionChanged = false;
  if (beforeBoard.fog.enabled && ['combatant:edit', 'combatant:hp', 'combatant:undo'].includes(action.type)) {
    const beforeBattle = state.battles.find(entry => entry.id === battle.id);
    const id = action.type === 'combatant:undo' ? beforeBattle.history.at(-1)?.id : p.id;
    if (board.tokens.some(token => token.combatantId === id)) {
      const previous = beforeBattle.combatants.find(c => c.id === id);
      const next = battle.combatants.find(c => c.id === id);
      visionChanged = !!previous && !!next && (revealsFog(previous) !== revealsFog(next) ||
        revealsFog(next) && (TokenStyle.size(previous.tokenSize) !== TokenStyle.size(next.tokenSize) ||
          TokenStyle.vision(previous.visionFeet) !== TokenStyle.vision(next.visionFeet)));
    }
  }
  const terrainChanged = action.type === 'terrain:door' ||
    action.type === 'terrain:add' && ['wall', 'door', 'window'].includes(p.kind) ||
    action.type === 'terrain:remove' && beforeBoard.terrain.some(item => item.id === p.id && ['wall', 'door', 'window'].includes(item.kind));
  if (visionChanged || gridChanged || terrainChanged || action.type === 'token:settings' && 'visionFeet' in p ||
      /^(token:(add|move|move-group|visibility)$|terrain:travel$|fog:|map:(image|select)$|battle:select$|scene:open$|party:import$|library:deploy$|combat:event-run$)/.test(action.type)) {
    s.boards = replaceActive(s.boards, s.activeMapId, current => {
      if (!current.fog.enabled) return current;
      const updated = { ...current, fog: { ...current.fog } };
      updateExploration(s, updated);
      return updated.fog.explored === current.fog.explored ? current : updated;
    });
  }
  s.revision++;
  return s;
}
module.exports = { initialState, migrateState, activeView, reducer, hpValue, cellAt: Geometry.cellAt, canMoveToken };
