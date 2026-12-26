const { app, BrowserWindow, WebContentsView, ipcMain, protocol, net, dialog, clipboard, session, shell, screen, Menu, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { beginMusicImport, mediaTools, youtubeVideoId } = require('./music-import.cjs');
const { activeView, reducer, canMoveToken } = require('./model.cjs');
const { readCharacter } = require('./lss-import.cjs');
const { publicDndUrl, readPublicResponse } = require('./dnd-import.cjs');
const { ROLES, CONDITIONS, playerMapActors, effectsFor } = require('./combat-rules.cjs');
const { DND_HOME, WEB_HOME, GEMINI, REFERENCE_LINKS, safeUrl, searchUrl, profileSites } = require('./reference.cjs');
const { autoUpdater } = require('electron-updater');
const { ReleaseUpdater, releases } = require('./release-updater.cjs');
const { ScreenThemes, themeIcon } = require('../ui/themes.js');
const { Locations } = require('../ui/locations.js');
const { createCampaignStore, writeJSON, assetPattern } = require('./campaigns.cjs');
const { createDesktopSettings, modes: startupModes, combatDensities, musicModes, bitrate: mp3Bitrate, exportedName } = require('./desktop-settings.cjs');
const { createCampaignWriter } = require('./campaign-writer.cjs');
const { createThumbnails } = require('./thumbnails.cjs');
const { rememberMapAction, rememberTravel, undoMapAction, inverseMapAction } = require('./map-history.cjs');
const { defaults: shortcutDefaults, validateShortcuts, restoreShortcuts, matchShortcut } = require('../ui/shortcuts.js');
const { searchCampaign } = require('./campaign-search.cjs');
const StatePatch = require('../ui/state-patch.js');
const { inspectCampaign } = require('./campaign-check.cjs');
const { replaceMedia, imageFile } = require('./media-repair.cjs');
const { partyPreview } = require('./party.cjs');
const { readBook, editBook, bookReferences } = require('./adventure-book.cjs');
const { pads, preferenceDefaults, padShortcut, moveSound } = require('../ui/sound-library.js');
const { audioResponse } = require('./audio-response.cjs');
const { localAddresses, startPlayerLink } = require('./player-link.cjs');
const { zoneSounds } = require('./zones.cjs');
const { padAsset, sanitizeSlot, normalizeProfiles, editProfile } = require('./soundpad-profiles.cjs');
const Geometry = require('../ui/map-geometry.js');
const TEST = process.env.DM_SCREEN_TEST === '1';
const mac = process.platform === 'darwin';
const appImage = process.platform === 'linux' && !!process.env.APPIMAGE;
const canAutoUpdate = process.platform === 'win32' || appImage;
app.setName('Адвентурикон');
if (appImage) app.commandLine.appendSwitch('disable-setuid-sandbox');
app.setPath('userData', process.env.DM_SCREEN_DATA || path.join(app.getPath('appData'), 'interactive-dm-screen'));
protocol.registerSchemesAsPrivileged([{ scheme: 'dm', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const PANELS = ['combat', 'music', 'map', 'info', 'characters'];
const REMOTE = { info: DND_HOME, web: WEB_HOME, characters: 'https://longstoryshort.app/characters/list/' };
const remoteZoomFactors = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const referenceTabs = new Map([['info', { kind: 'info' }], ['web', { kind: 'web' }]]);
const remoteKind = id => id === 'characters' ? id : referenceTabs.get(id)?.kind;
const partitionFor = kind => kind === 'web' ? 'dm-web' : `persist:dm-${kind}`;
const remotePanelFor = id => id === 'characters' ? id : 'info';
let referenceTab = 'info';
let referencePending, lastReferenceReport;
let zoomStore;
let siteZoom = new Map();
let shortcutStore;
let shortcuts = shortcutDefaults;
let soundStore, soundpadMedia, soundpadImport, soundPreferences = preferenceDefaults;
let activePads = [], soundpadPlaying = false;
let musicPosition = null;
const padIds = new Set(pads.map(([id]) => id));
const bundledAssets = new Set([
  'assets/demo-map.svg', 'assets/PressStart2P-Regular.ttf', 'assets/welcome-jingle.wav',
  'assets/tavern-toolbar.png', 'assets/control-pixels.svg',
  'assets/systems-pixels.svg',
  ...Object.keys(ScreenThemes).map(themeIcon), ...Locations.paths,
]);
const soundToMaster = payload => mainWindow?.webContents.send('status', { scope: 'retro-sound', ...payload });
let configuredPrimary = {};
const remoteHome = kind => configuredPrimary[kind]?.url ?? REMOTE[kind];
const profileLinks = id => (configuredPrimary[id]?.links ?? []).map((link, index) => ({ ...link, id: link.id ?? 'profile-' + index }));
function normalizeSoundPreferences(value) {
  const categories = Array.isArray(value?.categories) ? value.categories.slice(0, 32)
    .filter(name => typeof name === 'string').map(name => name.trim().slice(0, 40)).filter(Boolean) : preferenceDefaults.categories;
  const unique = categories.filter((name, index) => categories.findIndex(item => item.toLowerCase() === name.toLowerCase()) === index);
  const assignments = value?.assignment && typeof value.assignment === 'object' ? value.assignment : preferenceDefaults.assignment;
  return {
    ...Object.fromEntries(Object.entries(preferenceDefaults).filter(([, fallback]) => typeof fallback === 'boolean')
      .map(([key, fallback]) => [key, typeof value?.[key] === 'boolean' ? value[key] : fallback])),
    volume: typeof value?.volume === 'number' && Number.isFinite(value.volume) ? Math.min(1, Math.max(0, value.volume)) : preferenceDefaults.volume,
    categories: unique, ...normalizeProfiles(value, unique),
    assignment: Object.fromEntries(pads.map(([id]) => [id, unique.includes(assignments[id]) ? assignments[id] : '']))
  };
}
function saveSoundPreferences(next) {
  writeJSON(soundStore, next);
  soundPreferences = next;
  sendAll('status', { scope: 'sound-preferences', preferences: next });
}
const windows = new Map(), remotes = new Map(), sleepingSites = new Map(), windowSnapshots = new WeakMap();
const publicActors = new WeakMap();
const actorProjections = [new WeakMap(), new WeakMap()];
let mainWindow, state, store, assets, quitting = false, downloadProcess = null;
let campaigns, campaignBusy = false;
const campaignOperations = new Set();
const normalizedBooks = new WeakSet();
let desktopSettings;
let closingForSave = false, didFlushOnQuit = false;
const campaignWriter = createCampaignWriter(error => {
  console.warn('Не удалось сохранить кампанию:', error.message);
  sendAll('status', { scope: 'save-failed', text: 'Не удалось сохранить кампанию. Проверь свободное место и доступ к папке данных.' });
});
const mapHistory = new Map(), mapFuture = new Map();
function recordMapStep(stack, mapId, entry) {
  stack.set(mapId, [...(stack.get(mapId) ?? []), entry].slice(-30));
}
function discardFuture(mapId) {
  mapFuture.delete(mapId);
  // A portal is a single edit spanning two boards.
  for (const [id, entries] of mapFuture) {
    if (entries.some(step => step.from === mapId)) mapFuture.delete(id);
  }
}
let updateStatus = app.isPackaged && !canAutoUpdate
  ? { scope: 'update', phase: 'releases', text: 'Версии на GitHub ↗' }
  : { scope: 'update', phase: 'idle', text: 'Обновления' };
let musicStatus = { scope: 'music', phase: 'idle', text: '' };
const mapCameras = new Map();
let playerBlackout = false;
let presentation = null;
let recentImages = [];
let currentTheme = 'tavern';
let themeStore;
const themeImages = new Map();
const thumbnail = createThumbnails(nativeImage);

function getThemeImage(id) {
  if (!themeImages.has(id)) themeImages.set(id, nativeImage.createFromPath(path.join(__dirname, '..', 'ui', themeIcon(id))));
  return themeImages.get(id);
}

function applyWindowTheme(window) {
  window.setBackgroundColor(ScreenThemes[currentTheme].background);
  if (!mac) window.setIcon(getThemeImage(currentTheme));
  if (process.platform === 'win32' && window === mainWindow) {
    const marker = currentTheme === 'tavern' ? null : getThemeImage(currentTheme).resize({ width: 16 });
    window.setOverlayIcon(marker, `Тема «${ScreenThemes[currentTheme].name}»`);
  }
}
function localSender(event) {
  const url = event.senderFrame?.url || '';
  if (!url.startsWith('dm://app/') || !BrowserWindow.fromWebContents(event.sender)) throw new Error('Недопустимый источник');
}
function sendAll(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || !w.webContents.getURL().startsWith('dm://app/')) continue;
    if (playerSurface(w.webContents) && payload.scope !== 'appearance-theme') continue;
    w.webContents.send(channel, payload);
  }
}
const playerSurface = owner => ['map', 'preview', 'lan'].some(id => windows.get(id)?.webContents === owner);
let playerLink, playerLinkStarting = false;
const playerLinkAddresses = () => TEST ? ['127.0.0.1'] : localAddresses();
function stopPlayerLink() {
  playerLink?.stop();
  playerLink = null;
  const window = windows.get('lan');
  windows.delete('lan');
  if (window && !window.isDestroyed()) window.destroy();
}
function playerFrame() {
  const player = windows.get('map');
  return player && !player.isDestroyed() ? { size: player.getContentSize(), fullscreen: player.isFullScreen() } : null;
}
function syncPlayerFrame() {
  windows.get('preview')?.webContents.send('status', { scope: 'player-frame', frame: playerFrame() });
}
let recentCache;
function recentFor(view) {
  const sources = [recentImages, view.gallery, view.battlePortraits, state.adventureBook?.pages];
  if (!recentCache || sources.some((entry, i) => entry !== recentCache.sources[i])) {
    recentCache = { sources, images: recentImages.map(resolveImage).filter(Boolean) };
  }
  return recentCache.images;
}
function resolveImage(ref) {
  if (!ref) return null;
  if (ref.source === 'book') {
    const found = state.adventureBook?.pages?.some(page => page.runs?.some(run => run?.image === ref.id));
    return found && assetPattern.test(ref.id) ? { source: 'book', id: ref.id, title: 'Иллюстрация', image: ref.id } : null;
  }
  if (ref.source === 'location') {
    const scene = Locations.get(ref.id);
    return scene ? { ...ref, image: scene.image, title: scene.title } : null;
  }
  const item = ref.source === 'gallery'
    ? state.gallery.find(entry => entry.id === ref.id)
    : findPortrait(ref.id);
  return item?.image ? { ...ref, image: item.image, title: item.title ?? item.name } : null;
}
function findPortrait(id) {
  for (const battle of state.battles) {
    const actor = battle.combatants.find(entry => entry.id === id);
    if (actor) return actor;
  }
}
const publicRules = new WeakMap();
const publicPortraits = new WeakMap();
function windowState(owner, view = activeView(state)) {
  const mapCamera = mapCameras.get(view.activeMapId) ?? null;
  if (playerSurface(owner)) {
    if (!publicRules.has(view.rules)) publicRules.set(view.rules, { unit: view.rules.unit, cell: view.rules.cell, health: view.rules.health });
    const shareHealth = view.map.playerHealth !== false;
    const { tokens, roster } = playerTokens(view.tokens, view.map.tokenNames);
    const { visibleIds, aliases } = roster;
    let actors = publicActors.get(view.mapCombatants);
    if (!actors) { actors = new WeakMap(); publicActors.set(view.mapCombatants, actors); }
    if (!actors.has(roster)) {
      const visible = view.mapCombatants.filter(actor => visibleIds.has(actor.id));
      actors.set(roster, actorProjections.map((cache, i) => playerMapActors(visible, !!i, aliases, cache)));
    }
    return {
      state: { activeMapId: view.activeMapId, map: view.map, tokens, rules: publicRules.get(view.rules),
        mapCombatants: actors.get(roster)[Number(shareHealth)],
        visionOrigins: view.visionOrigins, round: view.turn ? view.round : null,
        order: publicTurnOrder(view.order, visibleIds), nextTurn: visibleIds.has(view.nextTurn) ? view.nextTurn : null,
        terrain: playerTerrain(view.terrain), drawings: view.drawings, templates: view.templates, fog: view.fog, turn: visibleIds.has(view.turn) ? view.turn : null },
      detached: ['map'], presentation: publicPortraits.get(presentation) ?? presentation, recentImages: [],
      mapCamera, campaignId: campaigns.index.active, playerBlackout, playerFrame: playerFrame()
    };
  }
  return {
    state: view, detached: [...windows.keys()], presentation, playerBlackout, campaignId: campaigns.index.active,
    campaigns: campaigns.index.profiles, canUndoMap: !!mapHistory.get(state.activeMapId)?.length,
    canRedoMap: !!mapFuture.get(state.activeMapId)?.length,
    recentImages: recentFor(view), mapCamera
  };
}
let lastPublicOrder;
function publicTurnOrder(order, visibleIds) {
  if (lastPublicOrder?.order === order && lastPublicOrder.visibleIds === visibleIds) return lastPublicOrder.visible;
  const visible = order.filter(id => visibleIds.has(id));
  lastPublicOrder = { order, visibleIds, visible };
  return visible;
}
let lastTokenProjection = { roster: { visibleIds: new Set(), aliases: new Map() }, tokens: [] };
const unnamedTokens = new WeakMap();
function playerTokens(tokens, nameMode = 'always') {
  const previous = lastTokenProjection;
  if (previous.source === tokens && previous.nameMode === nameMode) return previous;
  const visibleIds = new Set(), aliases = new Map(), visible = [];
  for (const token of tokens) {
    const id = token.combatantId;
    if (token.hidden) continue;
    visibleIds.add(id);
    // The turn queue and portrait initials must use the same public name as the map.
    const named = (token.nameDisplay ?? nameMode) === 'always';
    if (!named || token.nameText) aliases.set(id, named ? token.nameText : '?');
    if (!named && token.nameText) {
      if (!unnamedTokens.has(token)) {
        const { nameText, ...anonymous } = token;
        unnamedTokens.set(token, anonymous);
      }
      visible.push(unnamedTokens.get(token));
    } else visible.push(token);
  }
  // Keep the roster stable when only positions, elevations or styling changed.
  const old = previous.roster;
  const sameRoster = visibleIds.size === old.visibleIds.size && [...visibleIds].every(id => old.visibleIds.has(id)) &&
    aliases.size === old.aliases.size && [...aliases].every(([id, name]) => old.aliases.get(id) === name);
  lastTokenProjection = {
    source: tokens, nameMode, roster: sameRoster ? old : { visibleIds, aliases },
    tokens: visible.length === previous.tokens.length && visible.every((token, i) => token === previous.tokens[i]) ? previous.tokens : visible,
  };
  return lastTokenProjection;
}
const visibleTerrain = new WeakMap();
function playerTerrain(terrain) {
  if (!visibleTerrain.has(terrain)) {
    const privateItem = item => item.kind === 'portal' || item.kind === 'sound';
    visibleTerrain.set(terrain, terrain.some(privateItem) ? terrain.filter(item => !privateItem(item)) : terrain);
  }
  return visibleTerrain.get(terrain);
}
function changedFields(next, previous) {
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => previous[key] !== value));
}
const independentPanels = {
  music: new Set(['music', 'activeBattleId', 'activeMapId']),
  combat: new Set(['activeBattleId', 'activeMapId', 'combatants', 'order', 'manualOrder', 'round', 'turn', 'nextTurn',
    'acted', 'history', 'roundEvents', 'battleChoices', 'mapChoices', 'library', 'music', 'tokens', 'map', 'rules']),
  characters: new Set(['story', 'gallery', 'rules', 'sites', 'scenes', 'activeBattleId', 'activeMapId']),
  info: new Set(['bookmarks', 'rules', 'customTables', 'sites', 'scenes', 'library', 'activeBattleId', 'activeMapId']),
};
const extendedLimits = {
  'scene:open': 150000, 'party:import': 150000,
  'workspace:rules': 150000, 'story:save': 125000, 'story:draw': 125000, 'map:draw': 125000,
  'combatant:add': 60000, 'combatant:edit': 60000, 'library:save': 60000, 'table:save': 32000,
  'token:move-group': 150000, 'token:effect': 150000, 'token:settings': 150000, 'token:visibility': 150000,
};
function broadcast() {
  const view = activeView(state);
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && w.webContents.getURL().startsWith('dm://app/')) {
      const owner = w.webContents;
      const previous = windowSnapshots.get(owner);
      if (!previous) continue;
      const next = windowState(owner, view);
      for (const key of ['detached', 'recentImages', 'playerFrame']) {
        if (next[key] !== previous[key] && JSON.stringify(next[key]) === JSON.stringify(previous[key])) next[key] = previous[key];
      }
      const { state: localState, ...metadata } = changedFields(next, previous);
      let fields = localState ? changedFields(localState, previous.state) : {};
      const panel = new URL(owner.getURL()).searchParams.get('panel');
      const fieldsForPanel = independentPanels[panel];
      if (fieldsForPanel && next.campaignId === previous.campaignId) {
        fields = Object.fromEntries(Object.entries(fields).filter(([key]) => fieldsForPanel.has(key)));
      }
      if (next.campaignId === previous.campaignId) fields = StatePatch.encode(fields, previous.state);
      else fields = next.state;
      windowSnapshots.set(owner, next);
      if (Object.keys(fields).length || Object.keys(metadata).length) owner.send('state', { ...metadata, state: fields });
    }
  }
}
function commit(action) {
  if (closingForSave) throw new Error('Адвентурикон завершает сохранение');
  if (action.payload?.expectedCampaignId && campaigns.index.active !== action.payload.expectedCampaignId) {
    throw new Error('Кампания переключилась. Повтори действие.');
  }
  const priorBoards = state.boards;
  const changes = {};
  const next = reducer(state, action, changes, desktopSettings.values);
  const oldBattle = state.battles.find(entry => entry.id === state.activeBattleId);
  const nextBattle = next.battles.find(entry => entry.id === oldBattle.id);
  const fired = ['combat:next', 'combatant:remove'].includes(action.type) && nextBattle.events !== oldBattle.events
    ? nextBattle.events.filter((item, index) => item.fired && !oldBattle.events[index]?.fired) : [];
  const board = state.boards.find(entry => entry.id === state.activeMapId);
  const after = next.boards.find(entry => entry.id === board.id);
  let undo = after && rememberMapAction(action, board, after);
  if (action.type === 'token:move-group' || action.type === 'token:move' && oldBattle.turn === action.payload.id) {
    const spent = (nextBattle.movementUsed ?? 0) - (oldBattle.movementUsed ?? 0);
    if (spent > 0) undo = { ...(undo ?? { field: 'tokens', changes: [] }),
      movement: { battleId: oldBattle.id, round: oldBattle.round, actorId: oldBattle.turn, spent } };
  }
  campaignWriter.save(store, next);
  state = next;
  if (action.type === 'workspace:sites' || action.type === 'workspace:rules') syncReferenceSites();
  if (action.type === 'scene:open' || action.type === 'terrain:travel') presentation = null;
  if (undo) {
    discardFuture(board.id);
    recordMapStep(mapHistory, board.id, undo);
  }
  if (action.type === 'combat:event-run' && after &&
      (board.tokens !== after.tokens || board.terrain !== after.terrain)) discardFuture(board.id);
  if (action.type === 'terrain:travel') {
    const targetId = state.activeMapId;
    const previousTarget = priorBoards.find(map => map.id === targetId);
    const nextTarget = state.boards.find(map => map.id === targetId);
    const entry = rememberTravel(board, previousTarget, after, nextTarget);
    discardFuture(board.id);
    discardFuture(targetId);
    recordMapStep(mapHistory, targetId, entry);
  }
  if (action.type === 'map:remove') {
    mapCameras.delete(action.payload.id);
    mapHistory.delete(action.payload.id);
    discardFuture(action.payload.id);
    for (const [id, entries] of mapHistory) mapHistory.set(id, entries.filter(entry => entry.from !== action.payload.id));
  }
  if (action.type === 'map:settings' && 'rotation' in action.payload) mapCameras.delete(state.activeMapId);
  broadcast();
  if (changes.zones?.length) {
    mainWindow?.webContents.send('status', { scope: 'zone-events', zones: changes.zones.map(({ title, message }) => ({ title, message })) });
    for (const zone of changes.zones) if (zone.sound) soundToMaster({ id: zone.sound });
  }
  if (changes.effect) soundToMaster({ ids: [changes.effect], category: 'effects' });
  if (action.type === 'scene:open') {
    const sound = state.scenes.find(scene => scene.id === action.payload.id)?.sound;
    if (sound) soundToMaster({ ambience: sound });
  }
  if (fired.length) {
    for (const owner of new Set([mainWindow, windows.get('combat')])) {
      if (owner && !owner.isDestroyed()) owner.webContents.send('status', { scope: 'round-events', events: fired });
    }
  }
  if (action.type === 'combat:roll-initiative' && nextBattle.combatants.some((actor, i) =>
    actor.initiativeRoll && actor.initiativeRoll !== oldBattle.combatants[i]?.initiativeRoll)) {
    soundToMaster({ id: 'dice', category: 'dice' });
  }
  if (['combatant:conditions', 'combatant:hp', 'combatant:edit', 'combatant:undo'].includes(action.type)) {
    const id = action.payload?.id ?? oldBattle.history.at(-1)?.id;
    const previous = oldBattle.combatants.find(actor => actor.id === id);
    const actor = nextBattle.combatants.find(candidate => candidate.id === id);
    if (actor && previous && state.boards.some(map => map.tokens.some(token => token.combatantId === id))) {
      const earlier = new Set(effectsFor(previous, state.rules).map(effect => effect.id));
      const added = effectsFor(actor, state.rules).filter(effect => !earlier.has(effect.id) ||
        effect.id === 'exhaustion' && actor.exhaustion > previous.exhaustion);
      if (added.length) soundToMaster({ ids: added.map(effect => effect.id), category: 'effects' });
    }
  }
  return { ok: true, ...(changes.tableId && { id: changes.tableId }), ...(changes.blocked && { blocked: changes.blocked }) };
}
function handle(name, fn) {
  ipcMain.handle(name, async (event, payload) => {
    localSender(event);
    try {
      if (playerSurface(event.sender) && !['init', 'dock', 'fullscreen', 'rotate-player-map'].includes(name)) throw new Error('Экраном управляет мастер');
      if (name !== 'campaign') return await fn(event, payload);
      if (closingForSave) throw new Error('Адвентурикон завершает сохранение');
      const operation = fn(event, payload);
      campaignOperations.add(operation);
      try { return await operation; }
      finally { campaignOperations.delete(operation); }
    }
    catch (err) { return { ok: false, error: String(err.message || err).slice(0, 400) }; }
  });
}
function assetName(value) {
  if (typeof value !== 'string' || !assetPattern.test(value)) throw new Error('Неверное имя файла');
  return value;
}
function checkCampaign(id) {
  if (id !== campaigns.index.active) throw new Error('Кампания переключилась. Повтори действие.');
}
const imageExtensions = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const audioExtensions = ['mp3', 'wav', 'ogg', 'm4a', 'mp4', 'webm', 'flac'];
async function importAsset(file, kind) {
  const active = campaigns.index.active, directory = assets;
  const ext = path.extname(file).toLowerCase();
  const allowed = kind === 'audio' ? audioExtensions : imageExtensions;
  if (!allowed.includes(ext.slice(1))) throw new Error('Этот формат не поддерживается');
  const stat = await fs.promises.stat(file);
  if (!stat.isFile() || !stat.size) throw new Error('Выбери непустой файл');
  if (stat.size > (kind === 'audio' ? 1024 : 40) * 1024 * 1024) throw new Error('Файл слишком большой');
  const name = randomUUID() + ext;
  const target = path.join(directory, name);
  try {
    await fs.promises.copyFile(file, target + '.tmp', fs.constants.COPYFILE_EXCL);
    checkCampaign(active);
    await fs.promises.rename(target + '.tmp', target);
    checkCampaign(active);
  } finally { await fs.promises.rm(target + '.tmp', { force: true }); }
  return { ok: true, asset: name, title: path.basename(file, ext) };
}
async function availableMedia(campaign, directory, name) {
  if (typeof name !== 'string' || !assetPattern.test(name)) return false;
  const file = desktopSettings.track(campaign, name) ?? path.join(directory, name);
  const stat = await fs.promises.stat(file).catch(() => null);
  return !!stat?.isFile() && stat.size > 0;
}
async function repairMedia(campaign, id, uses) {
  const missing = assetName(id);
  const image = imageFile.test(missing);
  const onMap = !image && state.boards.some(board => board.terrain.some(item => item.kind === 'sound' && item.asset === missing));
  if (await availableMedia(campaign, assets, missing)) throw new Error('Файл уже доступен. Повтори проверку.');
  const selection = await dialog.showOpenDialog(mainWindow, {
    title: 'Найти пропавший файл', properties: ['openFile'],
    filters: [{ name: image ? 'Изображение' : 'Звук', extensions: image ? imageExtensions : onMap ? ['mp3'] : audioExtensions }]
  });
  if (selection.canceled || !selection.filePaths[0]) return { canceled: true };
  checkCampaign(campaign);
  const replacement = await importAsset(selection.filePaths[0], image ? 'image' : 'audio');
  try {
    if (await availableMedia(campaign, assets, missing)) throw new Error('Исходный файл снова доступен. Повтори проверку.');
    const plan = replaceMedia(state, missing, replacement.asset);
    if (plan.count !== uses) throw new Error('Список материалов изменился. Запусти проверку ещё раз.');
    const queues = [mapHistory, mapFuture].flatMap(history =>
      Array.from(history, ([key, entries]) => [history, key, entries.map(plan.remapStep)]));
    campaignWriter.save(store, plan.state);
    state = plan.state;
    for (const [history, key, entries] of queues) history.set(key, entries);
  } catch (error) {
    await fs.promises.rm(path.join(assets, replacement.asset), { force: true });
    throw error;
  }
  recentImages = recentImages.map(item => item.source === 'book' && item.id === missing ? { ...item, id: replacement.asset } : item);
  broadcast();
  return { ok: true };
}
function pasteImageBytes(bytes, ext) {
  if (bytes.length > 40 * 1024 * 1024) throw new Error('Изображение больше 40 МБ');
  const asset = randomUUID() + ext;
  fs.writeFileSync(path.join(assets, asset), bytes);
  return { ok: true, asset };
}
function boundsOnScreen(bounds, defaults) {
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return defaults;
  const displays = screen.getAllDisplays();
  const visible = displays.some(d => bounds.x + bounds.width > d.workArea.x + 80 && bounds.x < d.workArea.x + d.workArea.width - 80 && bounds.y + bounds.height > d.workArea.y + 80 && bounds.y < d.workArea.y + d.workArea.height - 80);
  if (!visible) return defaults;
  return { x: bounds.x, y: bounds.y, width: Math.max(360, Math.min(bounds.width, 7680)), height: Math.max(300, Math.min(bounds.height, 4320)) };
}
function secureWindow(options = {}, showInactive = false, keepHidden = false) {
  const { webPreferences, ...bounds } = options;
  const w = new BrowserWindow({ width: 1500, height: 950, minWidth: 940, minHeight: 640,
    backgroundColor: ScreenThemes[currentTheme].background, show: false, icon: getThemeImage(currentTheme), ...bounds,
    webPreferences: { ...webPreferences, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (mac) w.webContents.on('before-input-event', (_, input) => {
    w.webContents.setIgnoreMenuShortcuts(!!matchShortcut(input, shortcuts) || !!input.meta && input.code === 'KeyZ');
  });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('dm://app/')) e.preventDefault(); });
  if (process.platform === 'win32') w.on('show', () => applyWindowTheme(w));
  w.once('ready-to-show', () => {
    if (keepHidden || (TEST && process.env.DM_SCREEN_TEST_SHOW_INACTIVE !== '1')) return;
    if (TEST || showInactive) w.showInactive();
    else w.show();
  });
  return w;
}
function zoomHost(record) {
  const address = safeUrl(record.view.webContents.getURL()) || record.requested;
  return new URL(address).hostname;
}
function restoreRemoteZoom(record) {
  record.view.webContents.setZoomFactor(siteZoom.get(zoomHost(record)) ?? 1);
}
function adjustRemoteZoom(record, direction) {
  const host = zoomHost(record);
  const current = siteZoom.get(host) ?? 1;
  const next = direction === 'reset' ? 1 : direction === 'in'
    ? remoteZoomFactors.find(factor => factor > current + 0.001)
    : remoteZoomFactors.findLast(factor => factor < current - 0.001);
  if (next === undefined || next === current) return;
  const updated = new Map(siteZoom);
  if (next === 1) updated.delete(host);
  else {
    if (updated.size >= 500 && !updated.has(host)) updated.delete(updated.keys().next().value);
    updated.set(host, next);
  }
  try { writeJSON(zoomStore, [...updated]); }
  catch (error) { console.warn('Не удалось сохранить масштаб:', error.message); }
  siteZoom = updated;
  for (const entry of remotes.values()) {
    if (!entry.view.webContents.isDestroyed() && zoomHost(entry) === host) restoreRemoteZoom(entry);
  }
  reportReference();
}
function attachRemote(id, owner) {
  let record = remotes.get(id);
  if (!record) {
    const kind = remoteKind(id);
    const partition = partitionFor(referenceTabs.get(id)?.pinned ? 'custom' : kind);
    const view = new WebContentsView({ webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true,
      ...(mac ? { preload: path.join(__dirname, 'remote-zoom-preload.cjs') } : {}) } });
    view.setVisible(false);
    const saved = sleepingSites.get(id);
    sleepingSites.delete(id);
    record = { view, owner: null, requested: saved?.url ?? (referenceTabs.get(id)?.initialUrl || remoteHome(kind)), failed: false };
    remotes.set(id, record);
    const wc = view.webContents;
    wc.setZoomMode('isolated');
    if (!mac) wc.on('zoom-changed', (_, direction) => adjustRemoteZoom(record, direction));
    wc.on('before-input-event', (event, input) => {
      const pad = padShortcut(input);
      if (pad && input.type === 'keyDown') {
        event.preventDefault();
        if (!input.isAutoRepeat) soundToMaster({ id: pad, pad: true });
        return;
      }
      if (input.type === 'keyDown' && !input.isAutoRepeat) {
        if (input.key === 'Escape' && !input.control && !input.meta && !input.alt && !input.shift) {
          event.preventDefault();
          openMasterSettings();
          return;
        }
        const command = matchShortcut(input, shortcuts);
        if (command) {
          const target = command === 'fullscreen' || command.startsWith('reference-') && remotePanelFor(id) === 'info' ? record.owner : mainWindow;
          if (target && !target.isDestroyed()) {
            event.preventDefault();
            if (target !== record.owner && !TEST) { target.show(); target.focus(); }
            target.webContents.focus();
            target.webContents.send('status', { scope: 'shortcut', command });
            return;
          }
        }
      }
      if (input.type !== 'keyDown' || input.alt || !(input.control || (mac && input.meta))) return;
      const direction = ['Digit0', 'Numpad0'].includes(input.code) ? 'reset'
        : ['Equal', 'NumpadAdd'].includes(input.code) ? 'in'
          : ['Minus', 'NumpadSubtract'].includes(input.code) ? 'out' : null;
      if (!direction) return;
      event.preventDefault();
      adjustRemoteZoom(record, direction);
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      const destination = safeUrl(url);
      if (!destination) return { action: 'deny' };
      if (id !== 'characters') {
        if (['foreground-tab', 'background-tab'].includes(disposition)) {
          setImmediate(() => {
            if (!wc.isDestroyed() && record.owner && !record.owner.isDestroyed()) {
              openReferenceTab(record.owner, kind, destination, disposition === 'foreground-tab');
            }
          });
        }
        return { action: 'deny' };
      }
      // Authentication popups share only this site's browser session, without app APIs.
      return { action: 'allow', overrideBrowserWindowOptions: { width: 850, height: 720, autoHideMenuBar: true, webPreferences: { partition: `persist:dm-${id}`, sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    });
    const limitNavigation = event => {
      const destination = safeUrl(event.url);
      if (!destination || (id !== 'characters' && new URL(destination).hostname === 'accounts.google.com')) event.preventDefault();
    };
    wc.on('will-navigate', limitNavigation);
    wc.on('will-redirect', limitNavigation);
    wc.on('did-navigate', () => {
      record.failed = false;
      restoreRemoteZoom(record);
      reportReference();
    });
    wc.on('did-fail-load', (_, code, message, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      if (id === 'characters') sendAll('status', { scope: id, text: `Не удалось открыть сайт: ${message}. Нажмите ↻ для повтора.` });
      else {
        record.failed = true;
        if (safeUrl(url)) record.requested = url;
        setRemoteVisibility(id, false);
        reportReference();
      }
    });
    if (id !== 'characters') {
      wc.on('did-start-navigation', ({ url, isMainFrame }) => {
        if (isMainFrame && safeUrl(url)) {
          record.failed = false;
          record.requested = url;
          reportReference();
        }
      });
      for (const event of ['did-finish-load', 'did-navigate-in-page', 'page-title-updated', 'did-stop-loading']) {
        wc.on(event, reportReference);
      }
    }
    if (saved?.entries.length) {
      wc.navigationHistory.restore({ entries: saved.entries, index: saved.index }).catch(() => {
        if (!wc.isDestroyed() && !wc.getURL() && !wc.isLoadingMainFrame() && record.requested === saved.url) loadRemote(record, saved.url);
      });
    } else loadRemote(record, record.requested);
    setRemoteVisibility(id, false);
  }
  if (record.owner !== owner) {
    if (record.owner && !record.owner.isDestroyed()) record.owner.contentView.removeChildView(record.view);
    owner.contentView.addChildView(record.view); record.owner = owner;
  }
  return record.view;
}
function setRemoteVisibility(id, visible) {
  const record = remotes.get(id);
  if (!record) return;
  const { view } = record;
  if (!visible && record.idle && !view.getVisible()) return;
  clearTimeout(record.idle);
  record.idle = undefined;
  view.setVisible(visible);
  if (visible) return;
  const evict = () => {
    if (remotes.get(id) !== record || view.getVisible()) return;
    const wc = view.webContents;
    if (wc.isDestroyed()) return;
    if (wc.isLoadingMainFrame() || wc.isCurrentlyAudible()) {
      record.idle = setTimeout(evict, 60_000);
      record.idle.unref();
      return;
    }
    const nav = wc.navigationHistory;
    const current = nav.getActiveIndex(), start = Math.max(0, current - 20);
    const all = nav.getAllEntries().slice(start, start + 40);
    const entries = all.every(item => safeUrl(item.url)) ? all : [];
    const url = record.failed ? record.requested : safeUrl(wc.getURL()) || record.requested;
    const title = record.failed ? '' : wc.getTitle();
    disposeRemote(id);
    sleepingSites.set(id, { entries, index: Math.max(0, current - start), url, title });
    reportReference();
  };
  record.idle = setTimeout(evict, id === 'characters' ? 15 * 60_000 : 3 * 60_000);
  record.idle.unref();
}
function selectReferenceTab(id) {
  if (referenceTab !== id) setRemoteVisibility(referenceTab, false);
  referenceTab = id;
}
function openReferenceTab(owner, kind, url, foreground = true) {
  if (referenceTabs.size >= 10) {
    owner.webContents.send('status', { scope: 'reference-notice', text: 'Закрой вкладку, чтобы открыть новую. Всего доступно 10 вкладок.' });
    return;
  }
  const id = randomUUID();
  referenceTabs.set(id, { kind, initialUrl: url });
  if (foreground) selectReferenceTab(id);
  if (foreground) attachRemote(id, owner);
  reportReference();
}
function closeReferenceTab(owner, id) {
  if (Object.hasOwn(REMOTE, id) || referenceTabs.get(id)?.pinned || !referenceTabs.has(id)) return;
  const ids = [...referenceTabs.keys()];
  if (referenceTab === id) selectReferenceTab(ids[ids.indexOf(id) - 1] ?? 'web');
  referenceTabs.delete(id);
  disposeRemote(id);
  attachRemote(referenceTab, owner);
  reportReference();
}
function disposeRemote(id) {
  sleepingSites.delete(id);
  const record = remotes.get(id);
  if (record) {
    clearTimeout(record.idle);
    if (record.owner && !record.owner.isDestroyed()) record.owner.contentView.removeChildView(record.view);
    remotes.delete(id);
    record.view.webContents.close();
  }
}
function syncReferenceSites(reset = false) {
  const { sites } = state.sites;
  const previous = configuredPrimary;
  configuredPrimary = profileSites(state);
  for (const id of ['info', 'characters']) if (previous[id]?.url !== configuredPrimary[id]?.url) disposeRemote(id);
  const showRules = !!configuredPrimary.info, showSheets = !!configuredPrimary.characters;
  const current = referenceTabs.get(referenceTab);
  const existing = new Map([...referenceTabs].filter(([, entry]) => entry.pinned).map(([id, entry]) => [entry.initialUrl, id]));
  const pinned = sites.map(site => [!reset && existing.get(site.url) || randomUUID(),
    { kind: 'web', initialUrl: site.url, title: site.title, pinned: true }]);
  const keep = new Set(pinned.map(([id]) => id));
  const tabs = [...referenceTabs].filter(([id, entry]) => !entry.pinned && !Object.hasOwn(REMOTE, id));
  for (const [id, entry] of referenceTabs) if ((entry.pinned && !keep.has(id)) || (reset && !Object.hasOwn(REMOTE, id))) disposeRemote(id);
  referenceTabs.clear();
  if (showRules) referenceTabs.set('info', { kind: 'info', initialUrl: configuredPrimary.info.url });
  else disposeRemote('info');
  if (!showSheets) disposeRemote('characters');
  referenceTabs.set('web', { kind: 'web' });
  for (const [id, entry] of [...pinned, ...(reset ? [] : tabs)]) referenceTabs.set(id, entry);
  if (!referenceTabs.has(referenceTab) || reset) selectReferenceTab(showRules ? 'info' : pinned[0]?.[0] ?? 'web');
  else if (current?.pinned) selectReferenceTab(referenceTab);
  reportReference();
}
function loadRemote(record, url) {
  record.failed = false;
  record.requested = url;
  return record.view.webContents.loadURL(url).catch(() => {});
}
function referenceState() {
  const pages = {};
  const tabs = [];
  for (const [tab, { kind, initialUrl, pinned, title }] of referenceTabs) {
    const record = remotes.get(tab);
    const saved = sleepingSites.get(tab);
    const wc = record?.view.webContents;
    const loaded = wc && !wc.isDestroyed() ? safeUrl(wc.getURL()) : null;
    pages[tab] = {
      url: record?.failed ? record.requested : loaded || record?.requested || saved?.url || initialUrl || remoteHome(kind),
      title: loaded && !record.failed ? wc.getTitle() : saved?.title ?? '',
      bookmarkable: !!loaded && !record.failed && !wc.isLoadingMainFrame(),
      failed: !!record?.failed,
      canBack: wc?.navigationHistory.canGoBack() ?? Boolean(saved?.index > 0),
      canForward: wc?.navigationHistory.canGoForward() ?? Boolean(saved && saved.index + 1 < saved.entries.length),
      zoom: Math.round((record ? siteZoom.get(zoomHost(record)) ?? 1 : saved?.url ? siteZoom.get(new URL(saved.url).hostname) ?? 1 : 1) * 100)
    };
    if (!Object.hasOwn(REMOTE, tab)) tabs.push({ id: tab, pinned: !!pinned, title: title || pages[tab].title || new URL(pages[tab].url).hostname });
  }
  const sheets = remotes.get('characters');
  const sheetUrl = sleepingSites.get('characters')?.url ?? configuredPrimary.characters?.url;
  return { tab: referenceTab, kind: remoteKind(referenceTab), pages, tabs, primary: configuredPrimary,
    links: profileLinks('info'), sheetLinks: profileLinks('characters'),
    sheetsZoom: Math.round((sheets ? siteZoom.get(zoomHost(sheets)) ?? 1 : sheetUrl ? siteZoom.get(new URL(sheetUrl).hostname) ?? 1 : 1) * 100) };
}
function reportReference() {
  if (quitting || referencePending) return;
  referencePending = setImmediate(() => {
    referencePending = null;
    if (quitting) return;
    const next = referenceState(), key = JSON.stringify(next);
    if (key === lastReferenceReport) return;
    lastReferenceReport = key;
    for (const owner of new Set([mainWindow, windows.get('info'), windows.get('characters')])) {
      if (owner && !owner.isDestroyed() && owner.webContents.getURL().startsWith('dm://app/')) {
        owner.webContents.send('status', { scope: 'reference', ...next });
      }
    }
  });
}
async function referenceAction(event, { action, value }) {
  const owner = windows.get('info') || mainWindow;
  if (event.sender !== owner?.webContents) throw new Error('Открой справочник, чтобы продолжить');
  if (action === 'gemini') {
    const query = typeof value === 'string' ? value.trim().slice(0, 500) : '';
    if (query) await clipboard.writeText(query);
    await shell.openExternal(GEMINI);
    return { ok: true, copied: !!query };
  }
  if (action === 'remove-bookmark') return commit({ type: 'bookmark:remove', payload: { id: value } });
  if (action === 'table-source') {
    const table = require('../ui/random-tables.js').get(value);
    if (!table) throw new Error('Таблица не найдена');
    await shell.openExternal(table.source);
    return { ok: true };
  }
  if (action === 'new-tab') { openReferenceTab(owner, remoteKind(referenceTab)); return { ok: true }; }
  if (action === 'close-tab') { closeReferenceTab(owner, value ?? referenceTab); return { ok: true }; }
  let tab = referenceTab, destination = null;
  const extra = !Object.hasOwn(REMOTE, tab);
  if (action === 'tab' && referenceTabs.has(value)) tab = value;
  else if (action === 'shortcut' || action === 'shortcut-tab') {
    if (!configuredPrimary.info) throw new Error('Выбери справочник для профиля');
    if (!extra || remoteKind(tab) !== 'info') tab = 'info';
    destination = profileLinks('info').find(link => link.id === value)?.url;
    if (!destination) throw new Error('Раздел не найден');
    if (action === 'shortcut-tab') { openReferenceTab(owner, 'info', destination); return { ok: true }; }
  } else if (action === 'search') {
    destination = searchUrl(value, remoteKind(tab) === 'info' && configuredPrimary.info && new URL(configuredPrimary.info.url).hostname);
    if (!extra) tab = 'web';
  } else if (action === 'bookmark') {
    const item = state.bookmarks.find(entry => entry.id === value);
    destination = safeUrl(item?.url);
    if (!destination) throw new Error('Закладка не найдена');
    tab = item.tab === 'info' && configuredPrimary.info ? 'info' : 'web';
  } else if (!['back', 'forward', 'reload', 'external', 'save-bookmark', 'home', 'zoom-in', 'zoom-out', 'zoom-reset'].includes(action)) {
    throw new Error('Неизвестная команда справочника');
  }
  selectReferenceTab(tab);
  const wc = attachRemote(tab, owner).webContents;
  const record = remotes.get(tab);
  reportReference();
  if (destination) await loadRemote(record, destination);
  else if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (action === 'reload') await loadRemote(record, record.failed ? record.requested : safeUrl(wc.getURL()) || record.requested);
  else if (action === 'home') await loadRemote(record, referenceTabs.get(tab)?.initialUrl || remoteHome(remoteKind(tab)));
  else if (action.startsWith('zoom-')) adjustRemoteZoom(record, action.slice(5));
  else if (action === 'external') {
    const address = safeUrl(referenceState().pages[tab].url);
    if (address) await shell.openExternal(address);
  } else if (action === 'save-bookmark') {
    const page = referenceState().pages[tab];
    if (!page.bookmarkable) throw new Error('Дождись, пока страница загрузится');
    return commit({ type: 'bookmark:add', payload: { url: page.url, title: page.title, tab: remoteKind(tab) } });
  }
  return { ok: true };
}
function detach(id, focus = true) {
  if (!PANELS.includes(id) && id !== 'preview') throw new Error('Неизвестная панель');
  if (windows.has(id)) {
    const window = windows.get(id);
    if (focus && !TEST) { window.show(); window.focus(); }
    return { ok: true };
  }
  const defaults = { width: id === 'map' ? 1000 : 650, height: id === 'preview' ? 420 : 750 };
  if (id === 'map' && mainWindow && !TEST) {
    const primary = screen.getDisplayMatching(mainWindow.getBounds());
    const second = screen.getAllDisplays().find(display => display.id !== primary.id)?.workArea;
    if (second) Object.assign(defaults, {
      width: Math.min(defaults.width, second.width), height: Math.min(defaults.height, second.height),
      x: second.x + 24, y: second.y + 24
    });
  }
  const bounds = boundsOnScreen(state.layout.windows[id], defaults);
  const w = secureWindow({ ...bounds, minWidth: 360, minHeight: 300, title: 'Ширма · ' + id, autoHideMenuBar: true }, !focus);
  windows.set(id, w);
  w.loadURL(id === 'preview' ? 'dm://app/index.html?panel=map&preview=1' : `dm://app/index.html?panel=${id}`);
  let timer;
  const saveBounds = () => { clearTimeout(timer); timer = setTimeout(() => { if (!w.isDestroyed() && !quitting) commit({ type: 'layout:window', payload: { id, bounds: w.getNormalBounds() } }); }, 300); };
  if (id !== 'preview') { w.on('move', saveBounds); w.on('resize', saveBounds); }
  if (id === 'map') w.on('resize', syncPlayerFrame);
  w.on('close', () => {
    clearTimeout(timer);
    if (!quitting && id !== 'preview') commit({ type: 'layout:window', payload: { id, bounds: w.getNormalBounds() } });
    for (const [remoteId, remote] of remotes) {
      if (remote.owner === w && mainWindow && !mainWindow.isDestroyed()) {
        w.contentView.removeChildView(remote.view); mainWindow.contentView.addChildView(remote.view); remote.owner = mainWindow; setRemoteVisibility(remoteId, false);
      }
    }
  });
  w.on('closed', () => {
    windows.delete(id);
    if (id === 'map' && !windows.has('lan')) presentation = null;
    if (!quitting) broadcast();
  });
  if (id === 'map') {
    for (const [event, active] of [['enter-full-screen', true], ['leave-full-screen', false]]) w.on(event, () => {
      w.webContents.send('status', { scope: 'player-fullscreen', active });
      syncPlayerFrame();
    });
  }
  broadcast(); return { ok: true };
}
async function switchCampaign(id) {
  if (id === campaigns.index.active) return;
  if (downloadProcess) throw new Error('Дождись завершения загрузки музыки или отмени её');
  await campaignWriter.flushFile(store);
  const next = campaigns.select(id);
  stopPlayerLink();
  ({ state, assets, file: store } = next);
  syncReferenceSites(true);
  mapHistory.clear();
  mapFuture.clear();
  mapCameras.clear();
  presentation = null;
  recentImages = [];
  playerBlackout = windows.has('map');
  broadcast();
  soundToMaster({ ambience: { loops: [], ambientVolume: 1 } });
}
function openMasterSettings() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!TEST) { mainWindow.show(); mainWindow.focus(); }
  mainWindow.webContents.focus();
  mainWindow.webContents.send('status', { scope: 'open-settings' });
}
function setupIPC() {
  handle('open-master-settings', () => { openMasterSettings(); return { ok: true }; });
  handle('quit-app', event => {
    if (event.sender !== mainWindow.webContents) throw new Error('Команда доступна в главном окне');
    setImmediate(() => app.quit());
    return { ok: true };
  });
  handle('portal-map-preview', (_, { mapId, expectedCampaignId }) => {
    checkCampaign(expectedCampaignId);
    const board = state.boards.find(entry => entry.id === mapId);
    if (!board) throw new Error('Карта не найдена');
    const { image, grid, offsetX, offsetY, demo, gridType, gridEven, color, visible, opacity } = board.map;
    return { ok: true, image, grid, offsetX, offsetY, demo, gridType, gridEven, color, visible, opacity };
  });
  handle('event-map-doors', (_, { mapId, expectedCampaignId }) => {
    checkCampaign(expectedCampaignId);
    const board = state.boards.find(entry => entry.id === mapId);
    if (!board) throw new Error('Карта не найдена');
    const doors = board.terrain.filter(item => item.kind === 'door');
    return { ok: true, doors: doors.map(({ id, a }, index) => ({
      id, label: `Дверь ${index + 1} · ${Math.floor((a.x - board.map.offsetX) / board.map.grid)}, ${Math.floor((a.y - board.map.offsetY) / board.map.grid)}`
    })) };
  });
  handle('adventure-book', (event, change) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Книга доступна в главном окне мастера');
    checkCampaign(change.expectedCampaignId);
    if (closingForSave) throw new Error('Приложение закрывается');
    if (change.action === 'open') {
      const book = normalizedBooks.has(state.adventureBook) ? state.adventureBook : readBook(state.adventureBook);
      normalizedBooks.add(book);
      if (state.adventureBook !== book) state = { ...state, adventureBook: book };
      return { ok: true, book, references: bookReferences(state) };
    }
    if (!state.adventureBook) throw new Error('Сначала открой книгу');
    // No broadcast. Other surfaces never receive the manuscript or its images.
    const next = { ...state, adventureBook: editBook(state.adventureBook, change) };
    normalizedBooks.add(next.adventureBook);
    campaignWriter.save(store, next);
    state = next;
    return { ok: true };
  });
  handle('campaign-check', async (event, { expectedCampaignId }) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Проверка доступна в главном окне мастера');
    checkCampaign(expectedCampaignId);
    const directory = assets;
    const report = await inspectCampaign(state, name => availableMedia(expectedCampaignId, directory, name));
    checkCampaign(expectedCampaignId);
    return { ok: true, report };
  });
  handle('party-preview', (event, { sourceId, targetId, expectedCampaignId }) => {
    if (playerSurface(event.sender)) throw new Error('Отряд доступен только мастеру');
    checkCampaign(expectedCampaignId);
    return { ok: true, party: partyPreview(state, sourceId, targetId) };
  });
  handle('campaign-search', (event, { query, filter, expectedCampaignId }) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Поиск доступен в главном окне мастера');
    checkCampaign(expectedCampaignId);
    return { ok: true, matches: searchCampaign(state, query, filter) };
  });
  handle('master-shortcut', (_, command) => {
    if (typeof command !== 'string' || !Object.hasOwn(shortcutDefaults, command)) throw new Error('Команда недоступна');
    if (!TEST) { mainWindow.show(); mainWindow.focus(); }
    mainWindow.webContents.send('status', { scope: 'shortcut', command });
    return { ok: true };
  });
  handle('workspace-command', (event, { panel, command, id }) => {
    const allowed = (panel === 'characters' && command === 'note') || (panel === 'combat' && command === 'actor') ||
      (panel === 'info' && ['reference-address', 'reference-new', 'reference-close'].includes(command));
    if (!allowed || event.sender !== mainWindow.webContents) throw new Error('Команда недоступна');
    const target = windows.get(panel);
    if (!target || target.isDestroyed()) return { ok: true, sent: false };
    if (!TEST) { target.show(); target.focus(); }
    target.webContents.send('status', { scope: 'workspace-command', command, id });
    return { ok: true, sent: true };
  });
  handle('init', event => {
    const snapshot = windowState(event.sender);
    windowSnapshots.set(event.sender, snapshot);
    const base = { ...snapshot, version: app.getVersion(), mac, theme: currentTheme };
    // A projector, preview or LAN renderer has no use for GM tabs, hotkeys,
    // paths to recordings or private soundpad preferences.
    if (playerSurface(event.sender)) return base;
    return { ...base, updateStatus, musicStatus,
      mainFullscreen: event.sender === mainWindow?.webContents && mainWindow.isFullScreen(),
      conditionDefinitions: CONDITIONS, combatRoles: ROLES, referenceLinks: REFERENCE_LINKS,
      zoneSounds, desktop: desktopSettings.values,
      reference: referenceState(), shortcuts, soundPreferences, activePads, soundpadPlaying, musicPosition, test: TEST,
      systemSetup: !TEST || process.env.DM_SCREEN_SYSTEM_SETUP_TEST === '1',
      welcomeAtStart: !TEST || process.env.DM_SCREEN_WELCOME_TEST === '1' };
  });
  handle('desktop-settings', (event, value) => {
    const master = event.sender === mainWindow?.webContents;
    const validDensity = combatDensities.includes(value?.combatDensity);
    if (!master && (event.sender !== windows.get('combat')?.webContents || !validDensity)) throw new Error('Открой настройки в ширме');
    const patch = {};
    if (validDensity) patch.combatDensity = value.combatDensity;
    if (master) {
      for (const key of ['hideNewTokens', 'randomTokenFrames']) if (typeof value?.[key] === 'boolean') patch[key] = value[key];
      if (startupModes.includes(value?.startMode)) patch.startMode = value.startMode;
      if (musicModes.includes(value?.musicMode)) patch.musicMode = value.musicMode;
      if ('bitrate' in (value ?? {})) patch.bitrate = mp3Bitrate(value.bitrate);
    }
    desktopSettings.save(patch);
    if (patch.startMode) mainWindow.setFullScreen(patch.startMode === 'fullscreen');
    sendAll('status', { scope: 'desktop-settings', preferences: desktopSettings.values });
    return { ok: true, preferences: desktopSettings.values };
  });
  handle('choose-mp3-folder', async event => {
    const chosen = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Папка для скачанных MP3', defaultPath: desktopSettings.values.musicFolder ?? app.getPath('music'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (chosen.canceled || !chosen.filePaths[0]) return { canceled: true };
    desktopSettings.save({ musicFolder: chosen.filePaths[0] });
    sendAll('status', { scope: 'desktop-settings', preferences: desktopSettings.values });
    return { ok: true, preferences: desktopSettings.values };
  });
  handle('player-link', async (event, { action, address }) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Ссылкой управляет мастер');
    if (action === 'stop' && !playerLinkStarting) {
      stopPlayerLink();
      broadcast();
    }
    if (action === 'start' && !playerLink && !playerLinkStarting) {
      if (!playerLinkAddresses().includes(address)) throw new Error('Выбери доступный адрес локальной сети');
      playerLinkStarting = true;
      const window = secureWindow({ width: 1280, height: 800, useContentSize: true, frame: false,
        webPreferences: { offscreen: true } }, false, true);
      windows.set('lan', window);
      try {
        let latestPaint, paintCount = 0;
        window.webContents.frameRate = 8;
        window.webContents.on('paint', (_event, _dirty, image) => {
          if (!image.isEmpty()) latestPaint = { image, id: ++paintCount };
        });
        await window.loadURL('dm://app/index.html?panel=map&lan=1');
        const link = await startPlayerLink({ address, getFrame: () => latestPaint });
        if (quitting || windows.get('lan') !== window) {
          link.stop();
          throw new Error('Показ был остановлен');
        }
        playerLink = link;
        broadcast();
      } catch (error) {
        stopPlayerLink();
        broadcast();
        throw error;
      } finally { playerLinkStarting = false; }
    }
    if (action === 'copy' && playerLink) clipboard.writeText(playerLink.url);
    return { ok: true, addresses: playerLinkAddresses(), url: playerLink?.url ?? '', qr: playerLink?.qr ?? '' };
  });
  handle('sound-preferences', (_, values) => {
    const { categories, enabled, volume, clicks, book, dice, effects, movement } = values;
    saveSoundPreferences(normalizeSoundPreferences({ ...soundPreferences, categories: categories ?? soundPreferences.categories,
      enabled: enabled ?? soundPreferences.enabled, volume: volume ?? soundPreferences.volume, clicks: clicks ?? soundPreferences.clicks,
      book: book ?? soundPreferences.book,
      dice: dice ?? soundPreferences.dice, effects: effects ?? soundPreferences.effects, movement: movement ?? soundPreferences.movement }));
    return { ok: true };
  });
  handle('sound-assign-category', (_, { id, category }) => {
    if (!padIds.has(id) || category !== '' && !soundPreferences.categories.includes(category)) throw new Error('Категория или звук не найдены');
    const profile = soundPreferences.profiles.find(item => item.id === soundPreferences.selectedProfile);
    if (profile.id === 'standard' && !profile.slots[id]) {
      saveSoundPreferences({ ...soundPreferences, assignment: { ...soundPreferences.assignment, [id]: category } });
    } else {
      saveSoundPreferences(editProfile(soundPreferences, {
        type: 'save', id: profile.id, slot: id, value: { ...profile.slots[id], category }
      }));
    }
    return { ok: true };
  });
  handle('soundpad-edit', (_, action) => {
    if (action.type === 'save' && action.value?.asset && !soundpadFileExists(action.value.asset)) throw new Error('MP3 не найден');
    saveSoundPreferences(editProfile(soundPreferences, action));
    return { ok: true, preferences: soundPreferences };
  });
  handle('soundpad-preview', (_, data) => {
    const value = sanitizeSlot(data, soundPreferences.categories);
    if (value.asset && !soundpadFileExists(value.asset)) throw new Error('MP3 не найден');
    soundToMaster({ padPreview: value });
    return { ok: true };
  });
  handle('soundpad-import', async (event, url) => {
    if (typeof url === 'string') return importSoundpadYoutube(event.sender, url);
    const chosen = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      properties: ['openFile'], filters: [{ name: 'MP3', extensions: ['mp3'] }]
    });
    const file = !chosen.canceled && chosen.filePaths[0];
    if (!file) return { canceled: true };
    const info = await fs.promises.stat(file);
    if (path.extname(file).toLowerCase() !== '.mp3' || !info.isFile()) throw new Error('Выбери файл MP3');
    if (!info.size || info.size > 1024 ** 3) throw new Error('Размер MP3 должен быть от 1 байта до 1 ГБ');
    const asset = randomUUID() + '.mp3';
    await fs.promises.mkdir(soundpadMedia, { recursive: true });
    await fs.promises.copyFile(file, path.join(soundpadMedia, asset), fs.constants.COPYFILE_EXCL);
    return { ok: true, asset, title: path.basename(file, path.extname(file)) };
  });
  handle('soundpad-cancel', (event, scope = 'soundpad-import') => {
    if (soundpadImport?.scope === scope && (scope === 'soundpad-import' || event.sender === mainWindow.webContents)) {
      soundpadImport.stop();
    }
    return { ok: true };
  });
  handle('sound-pad', (_, id) => {
    if (!padIds.has(id) && id !== 'stop-ambient') throw new Error('Звук не найден');
    soundToMaster({ id, pad: true });
    return { ok: true };
  });
  handle('sound-pad-state', (event, { ids, playing }) => {
    if (event.sender !== mainWindow.webContents || typeof playing !== 'boolean' ||
        !Array.isArray(ids) || ids.length > padIds.size || ids.some(id => !padIds.has(id))) {
      throw new Error('Недопустимое состояние звуков');
    }
    activePads = ids;
    soundpadPlaying = playing;
    windows.get('music')?.webContents.send('status', { scope: 'sound-pad-state', ids, playing });
    return { ok: true };
  });
  handle('sound-click', () => { soundToMaster({ id: 'click', category: 'clicks' }); return { ok: true }; });
  handle('sound-dice', () => { soundToMaster({ id: 'dice', category: 'dice' }); return { ok: true }; });
  handle('sound-movement-preview', (_, id) => { soundToMaster({ id: moveSound(id) }); return { ok: true }; });
  ipcMain.on('music-position', (event, data) => {
    if (event.sender !== mainWindow?.webContents || data?.campaignId !== campaigns.index.active ||
        data.trackId !== state.music.current || !Number.isFinite(data.duration) || !Number.isFinite(data.time)) return;
    const duration = Math.max(0, data.duration);
    musicPosition = { campaignId: data.campaignId, trackId: data.trackId, duration, time: Math.max(0, Math.min(data.time, duration)) };
    windows.get('music')?.webContents.send('status', { scope: 'music-position', ...musicPosition });
  });
  handle('music-seek', (event, data) => {
    if (event.sender !== windows.get('music')?.webContents || !Number.isFinite(data?.time) ||
        !data.trackId || data.trackId !== state.music.current || data.campaignId !== campaigns.index.active) {
      throw new Error('Трек изменился или не загружен');
    }
    mainWindow.webContents.send('status', { scope: 'music-seek', campaignId: data.campaignId, trackId: data.trackId, time: data.time });
    return { ok: true };
  });
  handle('set-shortcuts', (_, value) => {
    const next = validateShortcuts(value);
    if (!next) throw new Error('У каждой команды должна быть своя буква от A до Z');
    writeJSON(shortcutStore, next);
    shortcuts = next;
    sendAll('status', { scope: 'shortcuts', bindings: shortcuts });
    return { ok: true };
  });
  handle('set-theme', (event, id) => {
    if (event.sender !== mainWindow?.webContents || typeof id !== 'string' || !Object.hasOwn(ScreenThemes, id)) {
      throw new Error('Неизвестная тема оформления');
    }
    if (currentTheme === id) return { ok: true };
    fs.writeFileSync(`${themeStore}.tmp`, JSON.stringify({ theme: id }), 'utf8');
    fs.renameSync(`${themeStore}.tmp`, themeStore);
    currentTheme = id;
    app.dock?.setIcon(getThemeImage(id));
    for (const window of BrowserWindow.getAllWindows()) applyWindowTheme(window);
    sendAll('status', { scope: 'appearance-theme', theme: id });
    return { ok: true };
  });
  handle('map-sound-import', async (event, { file, url }) => {
    if (event.sender !== mainWindow.webContents || campaignBusy) throw new Error('Открой карту в основной ширме');
    const campaign = campaigns.index.active, directory = assets;
    if (typeof url === 'string') {
      if (url.length > 4096) throw new Error('Ссылка слишком длинная');
      const result = await importSoundpadYoutube(event.sender, url, directory, 'map-sound-import');
      checkCampaign(campaign);
      return result;
    }
    if (file === undefined) {
      const pick = await dialog.showOpenDialog(mainWindow, { title: 'Звук на карте', properties: ['openFile'],
        filters: [{ name: 'MP3', extensions: ['mp3'] }] });
      if (pick.canceled || !pick.filePaths.length) return { ok: false, canceled: true };
      file = pick.filePaths[0];
    }
    if (typeof file !== 'string' || !path.isAbsolute(file) || !/\.mp3$/i.test(file)) throw new Error('Выбери MP3 с компьютера');
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || !stat.size || stat.size > 1024 ** 3) throw new Error('Нужен непустой MP3 до 1 ГБ');
    const asset = randomUUID() + '.mp3';
    checkCampaign(campaign);
    await fs.promises.copyFile(file, path.join(directory, asset), fs.constants.COPYFILE_EXCL);
    checkCampaign(campaign);
    return { ok: true, asset, title: path.parse(file).name };
  });
  handle('dispatch', async (event, action) => {
    if (playerSurface(event.sender)) throw new Error('Экраном управляет мастер');
    if (!action || typeof action.type !== 'string') throw new Error('Неверная команда');
    if (action.type.startsWith('workspace:') && event.sender !== mainWindow?.webContents) throw new Error('Открой настройки в ширме');
    const limit = Object.hasOwn(extendedLimits, action.type) ? extendedLimits[action.type] : 10000;
    if (JSON.stringify(action).length > limit) throw new Error('Неверная команда');
    if (['map:image', 'combatant:add', 'combatant:edit', 'library:save', 'terrain:add', 'terrain:edit-item'].includes(action.type) && action.payload?.image) assetName(action.payload.image);
    if (action.type === 'story:save' && action.payload && 'images' in action.payload) {
      const images = action.payload.images;
      if (!Array.isArray(images) || images.length > 12) throw new Error('В заметке помещается до 12 картинок');
      for (const value of images) {
        const image = assetName(value);
        if (!/\.(png|jpe?g|webp|gif)$/i.test(image) || !fs.existsSync(path.join(assets, image))) throw new Error('Изображение заметки отсутствует');
      }
    }
    if (action.type === 'map:battlemap') {
      if (campaignBusy || event.sender !== mainWindow.webContents) throw new Error('Открой карту в основной ширме');
      const entry = require('../ui/battlemaps.js').get(action.payload?.id);
      if (!entry) throw new Error('Карта отсутствует в библиотеке');
      const campaign = campaigns.index.active, image = randomUUID() + '.webp';
      const destination = path.join(assets, image);
      await fs.promises.copyFile(path.join(__dirname, '..', 'ui', entry.image), destination, fs.constants.COPYFILE_EXCL);
      checkCampaign(campaign);
      if (campaignBusy) throw new Error('Дождись смены кампании');
      return commit({ type: 'map:create', payload: { ...action.payload, title: entry.title, fog: action.payload.fogEnabled,
        image, grid: entry.grid, wallPlan: action.payload.walls === false ? null : entry.id } });
    }
    if (action.type === 'map:create' && action.payload?.image) assetName(action.payload.image);
    if (['terrain:add', 'terrain:edit-sound'].includes(action.type) && action.payload?.asset) {
      const name = assetName(action.payload.asset);
      if (!/\.mp3$/i.test(name) || !fs.existsSync(path.join(assets, name))) throw new Error('Звук отсутствует в кампании');
    }
    if (action.type === 'music:add') assetName(action.payload?.asset);
    if (action.type === 'gallery:add') {
      const name = assetName(action.payload?.image);
      if (!/\.(png|jpe?g|webp|gif)$/i.test(name) || !fs.existsSync(path.join(assets, name))) {
        throw new Error('Изображение отсутствует');
      }
    }
    if (['music:save-import', 'bookmark:add', 'bookmark:remove', 'combatant:import'].includes(action.type)) throw new Error('Команда недоступна');
    const result = commit(action);
    if (action.type === 'scene:open' && event.sender !== mainWindow.webContents) {
      mainWindow.webContents.send('status', { scope: 'scene-opened', id: action.payload.id });
    }
    return action.type === 'gallery:add' ? { ...result, id: state.gallery[0].id } : result;
  });
  function stepMap(context, historyByBoard, opposite) {
    if (closingForSave) throw new Error('Адвентурикон завершает сохранение');
    if (context.expectedCampaignId !== campaigns.index.active || context.expectedMapId !== state.activeMapId) {
      throw new Error('Карта переключилась');
    }
    const history = historyByBoard.get(state.activeMapId);
    if (!history?.length) return { ok: true };
    const entry = history.at(-1);
    const next = undoMapAction(state, entry);
    const inverse = inverseMapAction(state, next, entry);
    campaignWriter.save(store, next);
    if (inverse) recordMapStep(opposite, next.activeMapId, inverse);
    state = next;
    if (entry.field === 'map') mapCameras.delete(state.activeMapId);
    history.pop();
    broadcast();
    return { ok: true };
  }
  handle('map-undo', (_, context) => stepMap(context, mapHistory, mapFuture));
  handle('map-redo', (_, context) => stepMap(context, mapFuture, mapHistory));
  handle('campaign', async (event, { action, id, name, kind, ids, uses, expectedCampaignId }) => {
    if (event.sender !== mainWindow.webContents || campaignBusy) throw new Error('Дождись завершения операции с кампанией');
    if (action === 'repair-media') {
      checkCampaign(expectedCampaignId);
      campaignBusy = true;
      try { return await repairMedia(expectedCampaignId, id, uses); }
      finally { campaignBusy = false; }
    }
    if (['checkpoint-list', 'checkpoint-save', 'checkpoint-restore', 'checkpoint-remove'].includes(action)) {
      checkCampaign(expectedCampaignId);
      campaignBusy = true;
      try {
        if (action === 'checkpoint-restore') {
          if (downloadProcess) throw new Error('Дождись завершения загрузки музыки или отмени её');
          await switchCampaign(await campaigns.restoreCheckpoint(id));
          return { ok: true };
        }
        if (action === 'checkpoint-save') await campaigns.saveCheckpoint(state, name);
        if (action === 'checkpoint-remove') await campaigns.removeCheckpoint(id);
        return { ok: true, entries: await campaigns.listCheckpoints() };
      } finally { campaignBusy = false; }
    }
    if (action === 'select' || action === 'create') {
      campaignBusy = true;
      try {
        if (downloadProcess) throw new Error('Дождись завершения загрузки музыки или отмени её');
        await switchCampaign(action === 'create' ? campaigns.create(name) : id);
      } finally { campaignBusy = false; }
    } else if (action === 'rename') {
      campaigns.rename(id, name);
      broadcast();
    } else if (['export', 'import', 'export-bundle', 'import-bundle'].includes(action)) {
      campaignBusy = true;
      try {
        const bundle = action.endsWith('bundle');
        const filters = [bundle ? { name: 'Набор Адвентурикона', extensions: ['advpack'] } : { name: 'Архив кампании', extensions: ['tar.gz'] }];
        if (action === 'export' || action === 'export-bundle') {
          const chosen = await dialog.showSaveDialog(mainWindow, { defaultPath: bundle ? 'materials.advpack' : 'campaign.tar.gz', filters });
          if (chosen.canceled || !chosen.filePath) return { canceled: true };
          if (bundle) await campaigns.exportBundle(chosen.filePath, state, kind, ids);
          else await campaigns.exportArchive(chosen.filePath, state);
        } else {
          if (downloadProcess) throw new Error('Дождись завершения загрузки музыки или отмени её');
          const chosen = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters });
          if (chosen.canceled) return { canceled: true };
          if (bundle) {
            const count = await campaigns.importBundle(chosen.filePaths[0], () => state, next => {
              campaignWriter.save(store, next);
              state = next;
              broadcast();
            });
            return { ok: true, count };
          }
          await switchCampaign(await campaigns.importArchive(chosen.filePaths[0]));
        }
      } finally { campaignBusy = false; }
    } else throw new Error('Неизвестное действие кампании');
    return { ok: true };
  });
  handle('import-file', async (event, { kind }) => {
    const active = campaigns.index.active;
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), { properties: ['openFile'], filters: [{ name: kind === 'audio' ? 'Музыка' : 'Изображения', extensions: kind === 'audio' ? audioExtensions : imageExtensions }] });
    checkCampaign(active);
    return result.canceled ? { canceled: true } : importAsset(result.filePaths[0], kind);
  });
  handle('import-drop', (_, { path: file, kind }) => importAsset(file, kind));
  handle('read-dnd-card', async (event, { url, kind }) => {
    if (event.sender === windows.get('map')?.webContents || !['creature', 'item'].includes(kind)) throw new Error('Импорт доступен мастеру');
    const source = publicDndUrl(url, kind);
    if (!source) throw new Error('Перетащи ссылку на отдельную карточку dnd.su');
    const bytes = await readPublicResponse(net, source, 2 * 1024 * 1024);
    return { ok: true, source, html: bytes.toString('utf8') };
  });
  handle('read-dnd-icon', async (event, url) => {
    if (event.sender === windows.get('map')?.webContents) throw new Error('Импорт доступен мастеру');
    const source = publicDndUrl(url, 'portrait');
    if (!source) return { ok: true };
    const active = campaigns.index.active;
    const bytes = await readPublicResponse(net, source, 5 * 1024 * 1024);
    checkCampaign(active);
    const icon = nativeImage.createFromBuffer(bytes);
    if (icon.isEmpty()) return { ok: true };
    return pasteImageBytes(icon.resize({ width: Math.min(384, icon.getSize().width) }).toPNG(), '.png');
  });
  handle('import-lss', async (event, { file, expectedBattleId, template, fromClipboard }) => {
    const active = campaigns.index.active;
    if (!file && !fromClipboard) {
      const chosen = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
        properties: ['openFile'], filters: [{ name: 'Лист Long Story Short', extensions: ['json'] }],
      });
      if (chosen.canceled) return { canceled: true };
      [file] = chosen.filePaths;
    }
    checkCampaign(active);
    if (!file && !fromClipboard) return { canceled: true };
    if (!template && state.activeBattleId !== expectedBattleId) throw new Error('Бой переключился. Повтори импорт.');
    const maxBytes = 12 * 1024 * 1024;
    if (!fromClipboard && (path.extname(file).toLowerCase() !== '.json' || fs.statSync(file).size > maxBytes)) {
      throw new Error('Выбери JSON-файл Long Story Short размером до 12 МБ');
    }
    const raw = fromClipboard ? await clipboard.readText() : fs.readFileSync(file, 'utf8');
    checkCampaign(active);
    if (!template && state.activeBattleId !== expectedBattleId) throw new Error('Бой переключился. Повтори импорт.');
    if (Buffer.byteLength(raw) > maxBytes) throw new Error('JSON должен быть размером до 12 МБ');
    if (!raw.trim()) throw new Error('В буфере обмена нет JSON');
    const { portrait, initiativeNeedsReview, ...actor } = readCharacter(raw.replace(/^\uFEFF/, ''));
    if (portrait) actor.image = pasteImageBytes(portrait.bytes, portrait.extension).asset;
    return { ok: true, actor: { ...actor, role: 'player' }, initiativeNeedsReview };
  });
  handle('paste-image', async () => {
    const active = campaigns.index.active;
    const items = await clipboard.read().catch(() => []);
    checkCampaign(active);
    for (const item of items) {
      const type = item.types.find(t => ['image/png', 'image/jpeg', 'image/webp'].includes(t));
      if (type) {
        const bytes = Buffer.from(await (await item.getType(type)).arrayBuffer());
        checkCampaign(active);
        const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[type];
        return pasteImageBytes(bytes, ext);
      }
      // Windows Explorer puts a copied image file's path in FileNameW.
      const fileType = item.types.find(t => t.includes('osclipboard') && t.includes('FileNameW'));
      if (fileType) {
        const bytes = Buffer.from(await (await item.getType(fileType)).arrayBuffer());
        checkCampaign(active);
        const file = bytes.toString('utf16le').split('\0')[0];
        if (path.isAbsolute(file)) return importAsset(file, 'image');
      }
    }
    const image = clipboard.readImage();
    if (!image.isEmpty()) return pasteImageBytes(image.toPNG(), '.png');
    const formats = clipboard.availableFormats();
    for (const format of ['public.file-url', 'text/uri-list', 'x-special/gnome-copied-files']) {
      if (!formats.includes(format)) continue;
      const uri = clipboard.readBuffer(format).toString('utf8').split(/[\r\n\0]+/).find(line => line.startsWith('file://'));
      if (uri) return importAsset(fileURLToPath(uri), 'image');
    }
    throw new Error('В буфере обмена нет изображения');
  });
  handle('detach', (_, id) => detach(id));
  handle('show-players', (event, { source, id, caption, expectedCampaignId }) => {
    if (expectedCampaignId) checkCampaign(expectedCampaignId);
    if (playerSurface(event.sender)) throw new Error('Экраном управляет мастер');
    if (source === 'map') presentation = null;
    else {
      if (!['gallery', 'portrait', 'location', 'book'].includes(source)) throw new Error('Неизвестный источник изображения');
      const ref = { source, id };
      const image = resolveImage(ref);
      if (!image) throw new Error('Изображение не найдено');
      presentation = { ...image, ...(caption ? { caption: typeof caption === 'string' ? caption.trim().slice(0, 100) : '' } : {}) };
      // Only a caption explicitly supplied by the GM may accompany a portrait.
      if (source === 'portrait' || source === 'book') publicPortraits.set(presentation, { source, id, image: image.image, caption: presentation.caption });
      recentImages = [ref, ...recentImages.filter(item => item.source !== source || item.id !== id)].slice(0, 12);
      if (!windows.has('map') && !windows.has('lan')) detach('map', false);
    }
    broadcast();
    return { ok: true, covered: playerBlackout };
  });
  handle('show-token', (_, id) => {
    if (!activeView(state).tokens.some(token => token.combatantId === id)) return { ok: false, error: 'Жетон уже убран с карты' };
    sendAll('status', { scope: 'map-focus', id });
    return { ok: true };
  });
  handle('place-token', (event, { kind, id, expectedBattleId, expectedMapId }) => {
    if (event.sender !== windows.get('combat')?.webContents || !['actor', 'template'].includes(kind)) {
      throw new Error('Размещение доступно в трекере боя');
    }
    if (expectedBattleId !== state.activeBattleId || expectedMapId !== state.activeMapId) throw new Error('Карта или бой переключились');
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('status', { scope: 'map-place', kind, id, expectedBattleId, expectedMapId });
    return { ok: true };
  });
  handle('pin-note', (event, { id, expectedCampaignId }) => {
    if (event.sender !== windows.get('characters')?.webContents || !state.story.notes.some(note => note.id === id)) {
      throw new Error('Заметка недоступна');
    }
    if (expectedCampaignId !== campaigns.index.active) throw new Error('Кампания переключилась');
    if (!TEST) { mainWindow.show(); mainWindow.focus(); }
    mainWindow.webContents.send('status', { scope: 'map-pin-start', id });
    return { ok: true };
  });
  handle('dock', event => { const w = BrowserWindow.fromWebContents(event.sender); if (w !== mainWindow) w.close(); return { ok: true }; });
  handle('rotate-player-map', (event, { delta, expectedCampaignId, expectedMapId }) => {
    if (event.sender !== windows.get('map')?.webContents || ![-90, 90].includes(delta)) {
      throw new Error('Поворот доступен в окне карты игроков');
    }
    if (expectedMapId !== state.activeMapId || expectedCampaignId !== campaigns.index.active) throw new Error('Карта переключилась');
    const { map } = state.boards.find(board => board.id === state.activeMapId);
    const playerRotation = ((map.playerRotation ?? map.rotation ?? 0) + delta + 360) % 360;
    return commit({ type: 'map:settings', payload: { playerRotation, expectedCampaignId, expectedMapId } });
  });
  ipcMain.on('mirror-map', (event, preview) => {
    if (event.sender !== mainWindow?.webContents || !preview) return;
    if (preview.mapId !== state.activeMapId || (preview.campaignId && preview.campaignId !== campaigns.index.active)) return;
    const camera = preview.camera;
    if (camera && Number.isFinite(camera.x) && Number.isFinite(camera.y)) mapCameras.set(state.activeMapId, camera);
    if (typeof preview.blackout === 'boolean') playerBlackout = preview.blackout;
    if (typeof preview.blackout === 'boolean') broadcast();
    const ping = preview.ping;
    const token = preview.token;
    const board = state.boards.find(item => item.id === state.activeMapId);
    const original = token && board.tokens.find(item => item.combatantId === token.id);
    const movingActor = original && !original.hidden && activeView(state).mapCombatants.find(actor => actor.id === token.id);
    const valid = movingActor && Geometry.validCell(token, board.map) &&
      canMoveToken(board, original, token.col, token.row, token.waypoints, movingActor.tokenSize);
    let tokens;
    if (Array.isArray(preview.tokens)) {
      const actors = new Map(activeView(state).mapCombatants.map(actor => [actor.id, actor]));
      const visible = new Map(board.tokens.filter(entry => !entry.hidden).map(entry => [entry.combatantId, entry]));
      tokens = preview.tokens.slice(0, board.tokens.length).flatMap(cell => {
        const from = visible.get(cell?.id), actor = actors.get(cell?.id);
        return from && actor && Geometry.validCell(cell, board.map) &&
          canMoveToken(board, from, cell.col, cell.row, [], actor.tokenSize) ? [{ id: cell.id, col: cell.col, row: cell.row }] : [];
      });
    }
    const message = {
      scope: 'map-preview', mapId: state.activeMapId, camera: mapCameras.get(state.activeMapId) ?? null,
      blackout: playerBlackout,
      ...(ping && Number.isFinite(ping.x) && Number.isFinite(ping.y) ? { ping } : {}),
      ...(Object.hasOwn(preview, 'token') ? { token: valid ? token : null } : {}),
      ...(Object.hasOwn(preview, 'tokens') ? { tokens: tokens ?? null } : {})
    };
    for (const id of ['map', 'preview', 'lan']) windows.get(id)?.webContents.send('status', message);
  });
  handle('fullscreen', event => { const w = BrowserWindow.fromWebContents(event.sender); w.setFullScreen(!w.isFullScreen()); return { ok: true }; });
  ipcMain.on('resize-window', (event, p) => {
    try {
      localSender(event); const w = BrowserWindow.fromWebContents(event.sender);
      if (w === mainWindow || !Number.isFinite(p.width) || !Number.isFinite(p.height)) return;
      const area = screen.getDisplayMatching(w.getBounds()).workArea;
      w.setSize(Math.max(360, Math.min(Math.round(p.width), area.width)), Math.max(300, Math.min(Math.round(p.height), area.height)));
      if (p.snap && p.screenX > area.x + area.width - 40 && p.screenY > area.y + area.height - 40) w.setFullScreen(true);
    } catch { /* The detached window may have closed mid-drag. */ }
  });
  ipcMain.on('remote-bounds', (event, { id, bounds }) => {
    try {
      localSender(event); if ((TEST && process.env.DM_SCREEN_REMOTE_TEST !== '1') || !remoteKind(id)) return;
      if (id === 'characters' && !configuredPrimary.characters) return;
      const owner = BrowserWindow.fromWebContents(event.sender);
      if ((windows.get(remotePanelFor(id)) || mainWindow) !== owner) return;
      if (!bounds || bounds.width < 5 || bounds.height < 5 || id !== 'characters' && id !== referenceTab) {
        const record = remotes.get(id);
        if (record?.owner === owner) setRemoteVisibility(id, false);
        return;
      }
      const view = attachRemote(id, owner);
      if (remotes.get(id).failed || bounds.width < 5 || bounds.height < 5) { setRemoteVisibility(id, false); return; }
      const [maxW, maxH] = owner.getContentSize();
      const x = Math.max(0, Math.round(bounds.x)), y = Math.max(0, Math.round(bounds.y));
      view.setBounds({ x, y, width: Math.max(1, Math.min(maxW - x, Math.round(bounds.width))), height: Math.max(1, Math.min(maxH - y, Math.round(bounds.height))) });
      setRemoteVisibility(id, true);
    } catch { /* Window may close during a resize. */ }
  });
  handle('reference-action', referenceAction);
  if (mac) ipcMain.on('remote-wheel-zoom', (event, direction) => {
    if ((direction !== 'in' && direction !== 'out') || event.senderFrame !== event.sender.mainFrame) return;
    const record = [...remotes.values()].find(item => item.view.webContents === event.sender);
    if (record?.view.getVisible()) adjustRemoteZoom(record, direction);
  });
  handle('remote-action', async (event, { id, action, value }) => {
    if (!Object.hasOwn(REMOTE, id)) throw new Error('Неизвестный сайт');
    const owner = windows.get(remotePanelFor(id)) || mainWindow;
    if (event.sender !== owner?.webContents) throw new Error('Открой нужное окно');
    if (id === 'characters' && !configuredPrimary.characters) throw new Error('Сайт листов отключён');
    if (action === 'shortcut') {
      const link = profileLinks(id).find(link => link.id === value);
      if (!link) throw new Error('Подраздел не найден');
      attachRemote(id, owner);
      return loadRemote(remotes.get(id), link.url).then(() => ({ ok: true }));
    }
    if (action === 'home' && !remotes.has(id)) { attachRemote(id, owner); return { ok: true }; }
    const record = remotes.get(id);
    const wc = record?.view.webContents;
    if (['zoom-in', 'zoom-out', 'zoom-reset'].includes(action)) {
      if (!record || event.sender !== record.owner?.webContents) throw new Error('Открой страницу, чтобы изменить масштаб');
      adjustRemoteZoom(record, action.slice(5));
      return { ok: true };
    }
    if (action === 'external') await shell.openExternal(safeUrl(wc?.getURL()) || remoteHome(id));
    else if (wc && action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (wc && action === 'reload') wc.reload();
    else if (wc && action === 'home') await wc.loadURL(remoteHome(id));
    return { ok: true };
  });
  handle('download-music', (_, p) => {
    if (campaignBusy) throw new Error('Дождись завершения операции с кампанией');
    return downloadMusic(p);
  });
  handle('cancel-music', () => {
    downloadProcess?.stop('Загрузка отменена');
    return { ok: true };
  });
  handle('update', async (_, action) => {
    if (!app.isPackaged || TEST) return { ok: false, error: 'Обновления доступны в установленной версии. Сборки — на GitHub Releases.' };
    if (!canAutoUpdate) {
      if (action === 'check') await shell.openExternal(releases);
      return { ok: true };
    }
    try {
      if (action === 'check') await autoUpdater.checkForUpdates();
      else if (action === 'download' && updateStatus.phase === 'available') await autoUpdater.downloadUpdate();
      else if (action === 'install' && updateStatus.phase === 'downloaded') {
        if (campaignOperations.size) throw new Error('Дождись завершения операции с кампанией');
        await campaignWriter.flush();
        autoUpdater.quitAndInstall(false, true);
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
}
function reportMusic(phase, text, percent = null) {
  musicStatus = { scope: 'music', phase, text, percent };
  sendAll('status', musicStatus);
}
async function downloadMusic({ url, folder, bitrate, musicMode }) {
  const videoId = youtubeVideoId(url);
  if (!videoId) throw new Error('Вставьте ссылку на отдельное видео YouTube');
  if (downloadProcess) throw new Error('Дождитесь завершения текущей загрузки');
  if (!state.music.folders.includes(folder)) folder = 'Общее';
  const source = 'https://www.youtube.com/watch?v=' + videoId;
  const campaignId = campaigns.index.active;
  const quality = mp3Bitrate(bitrate ?? desktopSettings.values.bitrate);
  const mode = musicModes.includes(musicMode) ? musicMode : desktopSettings.values.musicMode;
  const directory = desktopSettings.values.musicFolder;
  if (mode !== 'library' && (!directory || !(await fs.promises.stat(directory).catch(() => null))?.isDirectory())) {
    throw new Error('Выбери доступную папку для MP3');
  }
  if (downloadProcess || campaignId !== campaigns.index.active || campaignBusy) throw new Error('Не удалось начать загрузку. Повтори действие.');
  desktopSettings.save({ bitrate: quality, musicMode: mode });
  sendAll('status', { scope: 'desktop-settings', preferences: desktopSettings.values });
  const available = state.music.tracks.flatMap(track => {
    if (youtubeVideoId(track.source) !== videoId || !assetPattern.test(track.asset)) return [];
    const external = desktopSettings.track(campaignId, track.asset);
    const file = external ?? path.join(assets, track.asset);
    const info = fs.statSync(file, { throwIfNoEntry: false });
    return info?.isFile() && info.size > 0 ? [{ ...track, file, external }] : [];
  });
  const exact = available.find(track => track.bitrate === quality && /\.mp3$/i.test(track.asset));
  const commitTrack = ({ asset, title, previousAsset }) => commit({ type: 'music:save-import',
    payload: { asset, title: title || videoId, previousAsset, folder, source, bitrate: quality } });
  if ((mode === 'library' && exact && !exact.external) ||
      (mode === 'folder' && exact?.external && path.dirname(exact.external) === directory)) {
    commitTrack(exact);
    reportMusic('done', 'MP3 уже сохранён на компьютере');
    return { ok: true };
  }
  const save = async ({ asset, title, previousAsset }) => {
    const record = { asset, title, previousAsset };
    if (mode === 'library') return commitTrack(record);
    const internal = path.join(assets, asset);
    const output = path.join(directory, exportedName(title || videoId, asset));
    await fs.promises.copyFile(internal, output, fs.constants.COPYFILE_EXCL).catch(() => {
      throw new Error('Не удалось сохранить MP3 в выбранной папке');
    });
    let registered = false;
    try {
      if (mode === 'folder') {
        desktopSettings.setTrack(campaignId, asset, output);
        registered = true;
        await fs.promises.unlink(internal);
      }
      return commitTrack(record);
    } catch (error) {
      if (registered) desktopSettings.setTrack(campaignId, asset, null);
      await fs.promises.unlink(output).catch(() => {});
      throw error;
    }
  };
  const tools = app.isPackaged ? path.join(process.resourcesPath, 'media') : path.join(__dirname, '..', '.tools', 'media');
  const cached = exact ? { ...exact, ready: true } : available.find(track => !/\.mp3$/i.test(track.asset));
  const { downloader, ffmpeg } = mediaTools(tools);
  if (!cached && !downloader) throw new Error('Не найден загрузчик YouTube');
  if (!cached?.ready && !ffmpeg) {
    throw new Error(mac ? 'Для импорта с YouTube установите FFmpeg (brew install ffmpeg).'
      : process.platform === 'linux' ? 'Для импорта с YouTube установите пакет ffmpeg через менеджер пакетов.'
      : 'Не найден конвертер MP3');
  }
  const job = beginMusicImport({ assets, downloader, ffmpeg, source, cached, bitrate: quality,
    nodePath: process.execPath, report: reportMusic, save });
  downloadProcess = job;
  try { return await job.done; }
  finally { downloadProcess = null; }
}
function soundpadFileExists(asset) {
  return typeof asset === 'string' && padAsset.test(asset) &&
    fs.statSync(path.join(soundpadMedia, asset), { throwIfNoEntry: false })?.isFile();
}
async function importSoundpadYoutube(owner, url, directory = soundpadMedia, scope = 'soundpad-import') {
  const id = youtubeVideoId(url);
  if (!id) throw new Error('Вставь ссылку на отдельное видео YouTube');
  if (soundpadImport) throw new Error('Дождись завершения предыдущей загрузки');
  const media = app.isPackaged ? path.join(process.resourcesPath, 'media') : path.join(__dirname, '..', '.tools', 'media');
  const { downloader, ffmpeg } = mediaTools(media);
  if (!downloader || !ffmpeg) throw new Error('Для загрузки с YouTube нужны yt-dlp и FFmpeg. Можно добавить MP3 с компьютера.');
  fs.mkdirSync(directory, { recursive: true });
  let imported;
  const report = (phase, text) => {
    if (!owner.isDestroyed()) owner.send('status', { scope, phase, text });
  };
  const job = beginMusicImport({ assets: directory, downloader, ffmpeg,
    source: `https://www.youtube.com/watch?v=${id}`, nodePath: process.execPath, report, save: file => { imported = file; } });
  soundpadImport = { ...job, scope };
  try {
    const result = await job.done;
    return result.ok ? { ok: true, asset: imported.asset, title: imported.title } : result;
  } finally { soundpadImport = null; }
}
function setupUpdater() {
  if (!canAutoUpdate) return;
  autoUpdater.setFeedURL({ provider: 'custom', updateProvider: ReleaseUpdater });
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const status = (phase, text, extra = {}) => { updateStatus = { scope: 'update', phase, text, ...extra }; sendAll('status', updateStatus); };
  autoUpdater.on('checking-for-update', () => status('checking', 'Проверяем обновления…'));
  autoUpdater.on('update-available', info => status('available', `Доступна версия ${info.version}`, { version: info.version }));
  autoUpdater.on('update-not-available', () => status('latest', 'Установлена последняя версия'));
  autoUpdater.on('download-progress', p => status('downloading', `Обновление: ${Math.round(p.percent)}%`));
  autoUpdater.on('update-downloaded', () => status('downloaded', 'Обновление готово. Перезапустить?'));
  autoUpdater.on('error', error => {
    console.warn('Ошибка обновления:', error);
    status('error', updateStatus.phase === 'checking'
      ? 'Не удалось проверить обновления. Попробуйте позже.'
      : 'Не удалось скачать или установить обновление. Попробуйте позже.');
  });
  if (app.isPackaged && !TEST) {
    setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 10000).unref();
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000).unref();
  }
}
app.whenReady().then(async () => {
  desktopSettings = createDesktopSettings(app.getPath('userData'));
  campaigns = createCampaignStore(app.getPath('userData'), desktopSettings.track);
  let opened;
  try { opened = campaigns.load(campaigns.index.active, true); }
  catch (error) {
    console.warn('Не удалось открыть активную кампанию:', error.message);
    opened = campaigns.select('main', true);
    dialog.showErrorBox('Кампания недоступна', 'Открыта первая кампания.');
  }
  ({ state, assets, file: store } = opened);
  if (opened.recovered) dialog.showErrorBox('Не удалось прочитать кампанию', 'Сохранена резервная копия файла. Открыта новая кампания.');
  themeStore = path.join(app.getPath('userData'), 'appearance.json');
  zoomStore = path.join(app.getPath('userData'), 'site-zoom.json');
  shortcutStore = path.join(app.getPath('userData'), 'shortcuts.json');
  soundStore = path.join(app.getPath('userData'), 'retro-audio.json');
  soundpadMedia = path.join(app.getPath('userData'), 'soundpad-media');
  soundPreferences = normalizeSoundPreferences(preferenceDefaults);
  if (fs.existsSync(soundStore)) {
    try { soundPreferences = normalizeSoundPreferences(JSON.parse(fs.readFileSync(soundStore, 'utf8'))); }
    catch (error) { console.warn('Не удалось прочитать настройки звука:', error.message); }
  }
  if (fs.existsSync(shortcutStore)) {
    try { shortcuts = restoreShortcuts(JSON.parse(fs.readFileSync(shortcutStore, 'utf8'))); }
    catch (error) { console.warn('Не удалось прочитать горячие клавиши:', error.message); }
  }
  if (fs.existsSync(zoomStore)) {
    try {
      const saved = JSON.parse(fs.readFileSync(zoomStore, 'utf8'));
      siteZoom = new Map(saved.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' &&
        entry[0].length <= 253 && remoteZoomFactors.includes(entry[1])).slice(0, 500));
    } catch (error) { console.warn('Не удалось прочитать масштаб сайтов:', error.message); }
  }
  if (fs.existsSync(themeStore)) {
    try {
      const { theme } = JSON.parse(fs.readFileSync(themeStore, 'utf8'));
      if (typeof theme === 'string' && Object.hasOwn(ScreenThemes, theme)) currentTheme = theme;
    } catch (error) { console.warn('Не удалось прочитать тему оформления:', error.message); }
  }
  app.dock?.setIcon(getThemeImage(currentTheme));
  protocol.handle('dm', async request => {
    const u = new URL(request.url);
    try {
      if (u.hostname !== 'app') return new Response('Forbidden', { status: 403 });
      let file;
      const relative = u.pathname.slice(1) || 'index.html';
      if (bundledAssets.has(relative) || /^assets\/(?:battlemaps\/(?:thumbs\/)?[a-z0-9_-]+\.webp|map-sounds\/[a-z0-9_-]+\.mp3)$/.test(relative)) {
        file = path.join(__dirname, '..', 'ui', relative);
      }
      else if (u.pathname.startsWith('/assets/')) {
        const campaign = u.searchParams.get('campaign');
        if (campaign && campaign !== campaigns.index.active) return new Response('Not found', { status: 404 });
        const name = assetName(decodeURIComponent(u.pathname.slice(8)));
        file = desktopSettings.track(campaigns.index.active, name) ?? path.join(assets, name);
        if (u.searchParams.get('thumb') === '1') {
          const bytes = await thumbnail(file);
          if (bytes) return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' } });
        }
      }
      else if (u.pathname.startsWith('/soundpad/')) {
        const name = decodeURIComponent(u.pathname.slice('/soundpad/'.length));
        if (!padAsset.test(name)) return new Response('Not found', { status: 404 });
        file = path.join(soundpadMedia, name);
      }
      else {
        const allowed = ['index.html', 'app.js', 'state-patch.js', 'battlemaps.js', 'battlemaps.css', 'map-sound-library.js', 'map-audio.js', 'map-audio.css', 'adventure-book.js', 'adventure-book.css', 'map-geometry.js', 'map-terrain.js', 'styles.css', 'tavern.css', 'themes.js', 'themes.css',
          'ambience.css', 'ambience.js', 'scene.css', 'story.js', 'story.css', 'session.js', 'session.css', 'party.js', 'checkpoints.js', 'workspace.css', 'icons.css',
          'shortcuts.js', 'campaign-tools.js', 'campaign-tools.css', 'sound-library.js', 'retro-audio.js', 'sound-tools.js', 'sound-tools.css',
          'dice.js', 'dice.css', 'portal-tools.js', 'token-style.js', 'player-labels.js', 'map-tools.js', 'map-tools.css', 'map-artwork.js', 'map-artwork-worker.js',
          'rules-profile.js', 'campaign-setup.js', 'map-workbench.js', 'interface.css',
          'locations.js', 'locations.css', 'release-history.js', 'system-catalog.js', 'system-editor.js', 'random-tables.js',
          'table-tools.js', 'systems.css', 'interface-10.css', 'rubikon.css', 'token-selection.js',
          'combat-tracker.js', 'combat-tracker.css', 'tutorial.js', 'tutorial-workspace.js', 'tutorial-settings.js'];
        if (!allowed.includes(relative)) return new Response('Not found', { status: 404 });
        file = path.join(__dirname, '..', 'ui', relative);
      }
      const result = await audioResponse(file, request) ?? await net.fetch(pathToFileURL(file).href, { headers: request.headers });
      const headers = new Headers(result.headers);
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'");
      return new Response(result.body, { status: result.status, headers });
    } catch { return new Response('Not found', { status: 404 }); }
  });
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
  for (const id of [...Object.keys(REMOTE), 'custom']) {
    const browserSession = session.fromPartition(partitionFor(id));
    browserSession.setPermissionRequestHandler((_, __, cb) => cb(false));
    browserSession.setPermissionCheckHandler(() => false);
    if (id === 'web' || id === 'custom') browserSession.on('will-download', event => event.preventDefault());
  }
  syncReferenceSites();
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'Правка', submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map(role => ({ role })) },
    { label: 'Окно', submenu: [{ role: 'minimize' }, { role: 'close' }, { role: 'togglefullscreen' }] },
  ]) : null);
  setupIPC(); setupUpdater();
  const savedBounds = desktopSettings.values.bounds;
  const displayBounds = savedBounds && screen.getDisplayMatching(savedBounds).workArea;
  const usableBounds = displayBounds && savedBounds.x < displayBounds.x + displayBounds.width - 100 &&
    savedBounds.y < displayBounds.y + displayBounds.height - 80 &&
    savedBounds.x + savedBounds.width > displayBounds.x + 100 && savedBounds.y + savedBounds.height > displayBounds.y + 80;
  mainWindow = secureWindow({ title: 'Адвентурикон', ...(usableBounds ? savedBounds : {}),
    fullscreen: desktopSettings.values.startMode === 'fullscreen' || TEST && process.env.DM_SCREEN_TEST_START_FULLSCREEN === '1' });
  for (const [event, active] of [['enter-full-screen', true], ['leave-full-screen', false]]) {
    mainWindow.on(event, () => mainWindow.webContents.send('status', { scope: 'main-fullscreen', active }));
  }
  mainWindow.on('close', event => {
    try { desktopSettings.save({ bounds: mainWindow.getNormalBounds() }); }
    catch (error) { console.warn('Не удалось сохранить размер окна:', error.message); }
    if (!didFlushOnQuit && !quitting) {
      event.preventDefault();
      app.quit();
      return;
    }
    for (const w of windows.values()) w.close();
  });
  await mainWindow.loadURL('dm://app/index.html');
});
app.on('before-quit', event => {
  if (!didFlushOnQuit) {
    event.preventDefault();
    if (closingForSave) return;
    closingForSave = true;
    // A checkpoint/export can still be packing media when the last window
    // closes. Finish that write (and any pending import) before flushing.
    Promise.allSettled([...campaignOperations]).then(() => campaignWriter.flush()).then(() => {
      didFlushOnQuit = true;
      app.quit();
    }, error => {
      closingForSave = false;
      dialog.showErrorBox('Кампания ещё не сохранена', error.message);
    });
    return;
  }
  quitting = true;
  stopPlayerLink();
  downloadProcess?.stop('Загрузка отменена');
  soundpadImport?.stop();
});
app.on('window-all-closed', () => app.quit());
