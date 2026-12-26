/* The renderer never reads local files directly. All mutations go through validated IPC. */
const $ = id => document.getElementById(id);
const api = window.dm;
const windowParams = new URLSearchParams(location.search);
const detachedPanel = windowParams.get('panel');
const isPreview = windowParams.has('preview');
const isLanPlayer = windowParams.has('lan');
const isPlayerMap = detachedPanel === 'map';
let state, detached = [], currentFolder = 'Общее', expanded = null;
let editingCombatant = null, editingContext, gridContext, playerSettingsContext, managedSlot;
let toastTimer, textSubmit, draggingToken = false, animating = false, musicBusy = false, currentUpdate;
let mapCamera = null, previewTokens = null, pendingMapFrame = 0;
let previewFrameInfo, campaignId, campaignChoices, canUndoMap = false, canRedoMap = false, rulerShortcut;
let restoreMapCamera = false, cancelTokenDrag = null;
let masterAutoFit = false, expandedMapMode = 'fill', boardLayout, boardProjection;
let playerBlackout = false;
let desktopPreferences;
let selectedToken = null, placement = null, removal = null, editingTemplate = null;
let selectedTokens = new Set();
let tokenToolsOpen = false;
let mapItemDraft = null, importedCharacter = null, readingCharacter = false;
let cancelEventCells;
let musicPosition, seekingTrack = false, cancelMusicFade;
const retro = !detachedPanel ? createRetroAudio() : null;
const soundTools = isPlayerMap ? null : createSoundTools({ retro, api, result, openDialog, toast });
if (!isPlayerMap && (!detachedPanel || detachedPanel === 'combat')) {
  createDiceMenu({ onToggle: syncRemoteBounds, playSound: () => result(api.soundDice()), toast });
}
const tokenDragType = 'application/x-dm-screen-token';
let combatRoles = {}, conditionDefinitions = [], conditionEdit, initiativeContext;
let reference = { tab: 'info', pages: {} };
let referenceTabsKey;
let referenceTablesOpen = false;
let shortcutBindings = DmShortcuts.defaults;
let presentation = null, recentImages = [], charactersTab = 'sheets', selectedImage = null, previewImage = null;
let gallerySection = 'images';
const workspaceTabs = { game: 'sheets', preparation: 'notes' };
const workspaceMode = () => state?.layout.mode ?? 'game';
const workspaceSizes = () => workspaceMode() === 'preparation' ? state.layout.preparation : state.layout;
const assetURL = (name, thumbnail = false) => `dm://app/assets/${encodeURIComponent(name)}?campaign=${encodeURIComponent(campaignId ?? 'main')}${thumbnail ? '&thumb=1' : ''}`;
const galleryURL = (entry, thumbnail = false) => entry.source === 'location'
  ? new URL(thumbnail ? Locations.get(entry.id).thumbnail : entry.image, location.href).href : assetURL(entry.image, thumbnail);
const mapArtwork = createMapArtwork($('map-image'), $('map-art-tiles'), () => { if (state) renderMap(); });
const escapeHTML = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mapDistance = value => RulesProfile.distance(value, state?.rules);
const combatTracker = !detachedPanel || detachedPanel === 'combat' ? createCombatTracker({
  onOpenActorMenu: fillCombatPopover,
  onDensityChange: async value => {
    const response = await result(api.desktopSettings({ combatDensity: value }));
    combatTracker.setDensity(response?.preferences?.combatDensity ?? desktopPreferences?.combatDensity);
  },
  refreshRemote: syncRemoteBounds,
}) : null;
function toast(message) { $('toast').textContent = message; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4500); }
async function result(promise) { const value = await promise; if (value?.error) toast(value.error); return value; }
const currentContext = () => ({ expectedBattleId: state?.activeBattleId, expectedMapId: state?.activeMapId, expectedCampaignId: campaignId });
const dispatch = (type, payload = {}, context = currentContext()) => result(api.dispatch(type, { ...payload, ...context }));
const mirrorMap = (preview, mapId = state.activeMapId) => api.mirrorMap({ ...preview, mapId, campaignId });
function openDialog(id) {
  combatTracker?.close(true);
  const dice = $('dice-menu');
  if (dice.matches(':popover-open')) dice.hidePopover();
  $(id).showModal();
  syncRemoteBounds();
}
function closeDialog(dialog) { dialog.close(); syncRemoteBounds(); }
// Native confirm blocks every Electron surface. Keep the question inside
// the current theme and treat Esc, a backdrop click or campaign switch as cancel.
function askConfirmation(message, action = 'Удалить', icon = 'trash') {
  const dialog = $('confirm-dialog');
  if (dialog.open) return Promise.resolve(false);
  const campaign = campaignId;
  $('confirm-title').textContent = action + '?';
  $('confirm-hint').textContent = message;
  $('confirm-action').textContent = action;
  $('confirm-title').dataset.pixelIcon = $('confirm-action').dataset.pixelIcon = icon;
  return new Promise(resolve => {
    let accepted = false;
    $('confirm-form').onsubmit = event => {
      event.preventDefault();
      accepted = true;
      closeDialog(dialog);
    };
    dialog.addEventListener('close', () => {
      $('confirm-form').onsubmit = null;
      resolve(accepted && campaign === campaignId);
    }, { once: true });
    openDialog(dialog.id);
    dialog.querySelector('[data-close-dialog]').focus();
  });
}
function openReleaseLog() {
  const welcome = $('welcome-dialog');
  if (welcome.open) closeDialog(welcome);
  const art = $('release-log-art');
  if (!art.hasAttribute('src')) art.src = 'assets/welcome-cartographer.webp';
  renderReleaseHistory();
  openDialog('release-log-dialog');
}
$('open-release-log').onclick = $('welcome-release-log').onclick = openReleaseLog;
const textField = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]');
function imageDraft(dialog, { choose, paste, remove, status, preview, limit = 1 }) {
  let assets = [], request = 0, busy = false;
  function update(next, message = '') {
    assets = next;
    preview(next);
    if (remove) remove.hidden = !assets.length;
    status.textContent = message;
    status.hidden = !message;
  }
  function setBusy(value) {
    busy = value;
    choose.disabled = paste.disabled = value;
    if (value) dialog.setAttribute('aria-busy', 'true');
    else dialog.removeAttribute('aria-busy');
  }
  function reset(next = []) {
    request++;
    setBusy(false);
    update(next.filter(Boolean));
  }
  async function read(load) {
    if (busy || !dialog.open) return;
    if (limit > 1 && assets.length >= limit) {
      update(assets, `В заметке помещается до ${limit} картинок.`);
      return;
    }
    const pending = ++request;
    const campaign = campaignId;
    setBusy(true);
    try {
      const response = await load();
      if (pending !== request || !dialog.open || campaign !== campaignId) return;
      if (response?.asset) update(limit === 1 ? [response.asset] : [...assets, response.asset]);
      else if (response?.error) update(assets, response.error);
    } catch {
      if (pending === request && dialog.open && campaign === campaignId) update(assets, 'Не удалось загрузить изображение.');
    } finally {
      if (pending === request) setBusy(false);
    }
  }
  const pasteImage = () => read(() => api.pasteImage());
  choose.onclick = () => read(() => api.importFile('image'));
  paste.onclick = pasteImage;
  if (remove) remove.onclick = () => reset();
  dialog.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyV' && !textField(event.target)) {
      event.preventDefault();
      pasteImage();
    }
  });
  dialog.addEventListener('paste', event => {
    if (!Array.from(event.clipboardData?.items ?? []).some(item => item.kind === 'file')) return;
    event.preventDefault();
    pasteImage();
  });
  dialog.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  });
  dialog.addEventListener('drop', event => {
    const file = event.dataTransfer.files[0];
    if (!file) return;
    event.preventDefault();
    read(() => api.importDrop(file, 'image'));
  });
  return { reset, pasteImage, remove: asset => update(assets.filter(entry => entry !== asset)),
    get assets() { return assets; }, get busy() { return busy; } };
}
const portraitDraft = imageDraft($('editor'), {
  choose: $('choose-portrait'), paste: $('paste-portrait'), remove: $('remove-portrait'), status: $('portrait-status'),
  preview: ([asset]) => { $('portrait-preview').innerHTML = asset ? `<img src="${assetURL(asset)}" alt="Портрет">` : '＋'; }
});
const noteDraft = imageDraft($('story-dialog'), {
  choose: $('choose-story-image'), paste: $('paste-story-image'), status: $('story-image-status'), limit: 12,
  preview: assets => {
    const preview = $('story-image-preview');
    preview.hidden = !assets.length;
    preview.replaceChildren(...assets.map((asset, index) => {
      const tile = document.createElement('div'), image = document.createElement('img'), remove = document.createElement('button');
      image.src = assetURL(asset);
      image.alt = `Изображение ${index + 1}`;
      remove.type = 'button';
      remove.dataset.pixelIcon = 'trash';
      remove.setAttribute('aria-label', `Убрать изображение ${index + 1}`);
      remove.onclick = () => noteDraft.remove(asset);
      tile.append(image, remove);
      return tile;
    }));
  }
});
function renderTheme(id) {
  if (!Object.hasOwn(ScreenThemes, id)) return;
  const root = document.documentElement;
  const theme = ScreenThemes[id];
  if (id === 'tavern') delete root.dataset.theme;
  else root.dataset.theme = id;
  root.style.setProperty('--theme-base', theme.background);
  root.style.setProperty('--theme-accent', theme.accent);
  $('theme-brand-icon').src = themeIcon(id);
  for (const button of $('screen-themes').children) {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === id));
  }
}
function populateThemePicker() {
  $('screen-themes').replaceChildren(...Object.entries(ScreenThemes).map(([id, theme]) => {
    const button = document.createElement('button');
    button.className = 'screen-theme';
    button.type = 'button';
    button.dataset.themeChoice = id;
    const swatch = document.createElement('span');
    swatch.className = 'theme-swatch';
    swatch.setAttribute('aria-hidden', 'true');
    swatch.style.setProperty('--swatch-base', theme.background);
    swatch.style.setProperty('--swatch-accent', theme.accent);
    button.append(swatch, theme.name);
    button.onclick = () => result(api.setTheme(id));
    return button;
  }));
}
function avatar(c, cls = 'avatar') { return `<span class="${cls}">${c.image ? `<img src="${assetURL(c.image, cls !== 'token-body')}" alt="">` : escapeHTML(c.name.slice(0, 1).toUpperCase())}</span>`; }
function combatPortrait(c) {
  if (!c.image) return avatar(c);
  return `<button class="portrait-button" data-preview-portrait="${c.id}" title="Открыть портрет" aria-label="Открыть портрет: ${escapeHTML(c.name)}">${avatar(c)}</button>`;
}
function conditionChips(actor, compact = false) {
  return actor.effects.map(effect => `<span class="condition-chip" data-condition="${escapeHTML(effect.id)}" title="${escapeHTML(effect.name)}${effect.rounds ? ` · Раундов осталось ${effect.rounds}` : ''}">
    ${escapeHTML(compact ? effect.badge : effect.name)}${effect.rounds ? ` · ${effect.rounds}` : ''}
  </span>`).join('');
}
function rollText(c) {
  const roll = c.initiativeRoll;
  if (!roll) return '';
  return `d20 ${roll.die} ${roll.bonus >= 0 ? '+' : '−'} ${Math.abs(roll.bonus)} = ${c.initiative}`;
}
const combatCardCache = new WeakMap();
function combatCard(c, placed, index, acted) {
  const rules = state.rules;
  const active = state.turn === c.id, completed = acted.has(c.id);
  const cached = combatCardCache.get(c);
  if (cached && cached.campaignId === campaignId && cached.rules === rules && cached.placed === placed &&
      cached.active === active && cached.completed === completed && cached.index === index) return cached.html;
  const { health, resource } = rules;
  const healthLabel = escapeHTML(health);
  const name = escapeHTML(c.name);
  const bonus = c.role !== 'enemy' && c.initiativeBonus !== 0 ? `Иниц. ${c.initiativeBonus > 0 ? '+' : ''}${c.initiativeBonus}` : '';
  const initiative = escapeHTML(rollText(c));
  const details = escapeHTML([active && 'Сейчас', combatRoles[c.role], bonus, completed && 'Сходил'].filter(Boolean).join(' · '));
  const hpPercent = c.hp / c.maxHp * 100;
  const html = `<article class="combat-card ${active ? 'active-turn' : ''} ${c.hp === 0 ? 'dead' : ''}" data-id="${c.id}" data-role="${escapeHTML(c.role)}" ${active ? 'aria-current="true"' : ''} draggable="true">
    <div class="combat-main">
      <span class="combat-order" title="Место в очереди">${index + 1}</span>
      ${combatPortrait(c)}
      <div class="combat-details">
        <strong class="combat-name" title="${name}">${name}</strong>
        <div class="combat-meta" title="${details}">${details}</div>
      </div>
      <div class="combat-vitals" data-health="${c.hp === 0 ? 'zero' : hpPercent <= 30 ? 'low' : 'ok'}">
        <button type="button" class="hp-readout" data-pixel-icon="heart" data-hp-action="${c.id}" data-combat-popover="combat-hp-popover"
          aria-expanded="false" aria-haspopup="dialog" aria-controls="combat-hp-popover" aria-label="${healthLabel} ${name}, ${c.hp} из ${c.maxHp}"
          title="Изменить ${healthLabel}">${c.hp}<small> / ${c.maxHp}</small></button>
        <div class="hp-bar" aria-hidden="true"><div style="width:${hpPercent}%"></div></div>
      </div>
      <div class="combat-row-actions">
        <button type="button" class="card-menu initiative-value" data-initiative="${c.id}" title="${initiative || 'Вписать инициативу'}" aria-label="Инициатива ${name}" data-pixel-icon="dice">${c.initiative ?? '—'}</button>
        <button type="button" class="card-menu condition-button" data-conditions="${c.id}" title="${c.effects.length ? escapeHTML(c.effects.map(effect => effect.name).join(', ')) : 'Состояния'}"
          aria-label="Состояния ${name}" data-pixel-icon="shield">${c.effects.length || ''}</button>
        <button type="button" class="to-map card-menu" ${placed ? `data-token-remove="${c.id}" title="На карте · убрать или Shift + щелчок для показа"` : `data-token-add="${c.id}" title="Выбрать клетку на карте"`}
          aria-label="${placed ? 'Убрать с карты' : 'На карту'}: ${name}" data-pixel-icon="${placed ? 'check' : 'token'}"></button>
        <button type="button" class="card-menu combat-more" data-combat-more="${c.id}" data-combat-popover="combatant-actions"
          aria-expanded="false" aria-controls="combatant-actions" aria-label="Действия: ${name}" title="Действия участника">…</button>
      </div>
    </div>
    ${c.effects.length || resource && c.maxResource > 0 ? `<div class="combat-status">
      ${resource && c.maxResource > 0 ? `<button type="button" class="quiet combat-resource" data-edit="${c.id}" data-pixel-icon="shield">${escapeHTML(resource)} · ${c.resource} / ${c.maxResource}</button>` : ''}
      ${c.effects.length ? `<div class="card-conditions">${conditionChips(c)}</div>` : ''}
    </div>` : ''}
  </article>`;
  combatCardCache.set(c, { campaignId, rules, placed, active, completed, index, html });
  return html;
}
const hpDrafts = new Map();
const combatHpForm = $('combat-hp-form');
const combatHpInput = combatHpForm.querySelector('input');
let combatBattle, combatantsRef, combatantsById;
const combatantNames = new WeakMap();
const cardMarkup = new WeakMap();
function renderCards(list, cards, key, empty = '') {
  if (!cards.length) {
    if (empty || list.firstChild) list.innerHTML = empty;
    return;
  }
  let existing, template;
  let cursor = list.firstElementChild;
  for (const { id, html } of cards) {
    // Stepping through an unchanged queue needs no index or detached markup.
    const old = cursor?.dataset[key] === id ? cursor :
      cursor && (existing ??= new Map(Array.from(list.children, node => [node.dataset[key], node]))).get(id);
    let node = old;
    if (!node || cardMarkup.get(node) !== html) {
      template ??= document.createElement('template');
      template.innerHTML = html;
      node = template.content.firstElementChild;
      cardMarkup.set(node, html);
      if (old) {
        old.replaceWith(node);
        if (old === cursor) cursor = node;
      }
    }
    if (node !== cursor) list.insertBefore(node, cursor);
    cursor = node.nextElementSibling;
  }
  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
}
function setNextTurnLabel(active) {
  const button = $('next-turn'), label = active ? 'Следующий ход' : 'Начать бой';
  if (button.getAttribute('aria-label') === label) return;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.dataset.pixelIcon = active ? 'turn' : 'play';
  button.querySelector('.control-label').textContent = label;
  button.querySelector('.compact-label').textContent = active ? 'Далее' : 'Начать';
}
function renderCombat() {
  $('combat-count').textContent = state.combatants.length;
  const round = `Раунд ${state.round}`, progress = ` · ${state.acted.length}/${state.combatants.length}`;
  if ($('round-index').textContent !== round) $('round-index').textContent = round;
  if ($('round-progress').textContent !== progress) $('round-progress').textContent = progress;
  $('round').title = 'Номер раунда и количество завершённых ходов';
  $('undo-hp').disabled = !state.history.length;
  $('next-turn').disabled = !state.combatants.length;
  setNextTurnLabel(Boolean(state.turn));
  $('roll-initiative').disabled = !state.combatants.length;
  $('reset-order').hidden = !state.manualOrder;
  const key = `${campaignId}:${state.activeBattleId}`;
  if (combatBattle !== key) {
    combatBattle = key;
    combatTracker?.close();
    hpDrafts.clear();
    $('combat-search').value = $('combat-role-filter').value = '';
  }
  const query = $('combat-search').value.trim().toLocaleLowerCase('ru');
  const role = $('combat-role-filter').value;
  $('clear-combat-filter').disabled = !query && !role;
  $('toggle-combat-filter').toggleAttribute('data-filtering', Boolean(query || role));
  if (combatantsRef !== state.combatants) {
    combatantsRef = state.combatants;
    combatantsById = new Map(combatantsRef.map(c => [c.id, c]));
  }
  const byId = combatantsById;
  const current = byId.get(state.turn);
  $('end-combat').hidden = !current;
  $('current-turn').hidden = !current;
  if (current) {
    $('turn-actor').textContent = current.name;
    $('turn-actor').title = `Ходит ${current.name} · Перейти к карточке`;
    $('turn-hp').textContent = `${current.hp}/${current.maxHp}`;
    $('turn-conditions').hidden = !current.effects.length;
    $('turn-conditions').innerHTML = conditionChips(current, true);
    for (const button of $('current-turn').querySelectorAll('[data-quick-hp]')) {
      button.disabled = button.dataset.quickHp.startsWith('-') ? current.hp === 0 : current.hp === current.maxHp;
    }
  }
  const placed = new Set(state.tokens.map(t => t.combatantId));
  const acted = new Set(state.acted);
  const cards = state.order.flatMap((id, index) => {
    const c = byId.get(id);
    if (role && role !== c.role) return [];
    if (query) {
      if (!combatantNames.has(c)) combatantNames.set(c, c.name.toLocaleLowerCase('ru'));
      if (!combatantNames.get(c).includes(query)) return [];
    }
    return [{ id, html: combatCard(c, placed.has(id), index, acted) }];
  });
  const list = $('combat-list');
  const searchEmpty = state.combatants.length > 0;
  renderCards(list, cards, 'id', `<div class="empty-state illustrated-empty"><span data-pixel-icon="${searchEmpty ? 'search' : 'swords'}" aria-hidden="true"></span><strong>${searchEmpty ? 'Никого не нашли' : 'Бойцов пока нет'}</strong><p>${searchEmpty ? 'Попробуй другой запрос или выбери все стороны.' : 'Добавь участника или выбери заготовку.'}</p></div>`);
  for (const id of hpDrafts.keys()) if (!byId.has(id)) hpDrafts.delete(id);
  combatTracker?.refresh(cards.length);
  ambience.combat(list, byId, state.activeBattleId, state.turn, state.round);
  if ($('initiative-dialog').open) renderInitiative();
}
function fillCombatPopover(menu, id, opening = false) {
  const actor = combatantsById?.get(id);
  if (!actor) return false;
  if (menu === 'combat-hp-popover') {
    $('combat-hp-title').textContent = `${actor.name} · ${actor.hp} / ${actor.maxHp}`;
    combatHpForm.dataset.id = id;
    combatHpInput.setAttribute('aria-label', `Изменение ${state.rules.health} ${actor.name}`);
    if (opening) combatHpInput.value = hpDrafts.get(id) ?? '';
    $('combat-hp-edit').dataset.edit = id;
    $('combat-hp-edit').textContent = `Текущее и максимальное ${state.rules.health}`;
    for (const button of $('combat-hp-popover').querySelectorAll('[data-card-hp]')) {
      button.disabled = Number(button.dataset.cardHp) < 0 ? actor.hp === 0 : actor.hp === actor.maxHp;
    }
  } else {
    $('combatant-actions-title').textContent = actor.name;
    const roll = $('combatant-roll');
    roll.hidden = actor.role !== 'enemy';
    if (roll.hidden) delete roll.dataset.rollActor;
    else roll.dataset.rollActor = id;
    const index = state.order.indexOf(id);
    for (const button of [$('combatant-move-up'), $('combatant-move-down')]) {
      button.dataset.orderId = id;
      button.disabled = button.dataset.orderDelta === '-1' ? index <= 0 : index + 1 >= state.order.length;
    }
    $('combatant-edit').dataset.edit = $('combatant-duplicate').dataset.duplicate = $('combatant-remove').dataset.remove = id;
  }
  return true;
}
let lastTokenActors, mapActorLookup;
function mapActors() {
  if (lastTokenActors !== state.mapCombatants) {
    lastTokenActors = state.mapCombatants;
    mapActorLookup = new Map(lastTokenActors.map(actor => [actor.id, actor]));
  }
  return mapActorLookup;
}
function frameMarkup(id) {
  const [, , light, shade, shape, decoration, accent] = TokenStyle.frame(id);
  const cut = accent ? ' data-cut="stepped"' : '';
  const accentColor = accent ? `;--frame-accent:${accent}` : '';
  return `<span class="pixel-token-frame frame-shape" data-shape="${shape}" data-decoration="${decoration}"${cut} style="--frame-light:${light};--frame-shade:${shade}${accentColor}" aria-hidden="true"></span>`;
}
function playerRim(frame) {
  return `<span class="token-rim frame-shape" data-shape="${TokenStyle.frame(frame)[4]}" aria-hidden="true"></span>`;
}
function playerTokenStyle(node, map) {
  node.dataset.outline = TokenStyle.playerOutline(map.playerOutline);
  node.style.setProperty('--rim-color', TokenStyle.outlineColor(map.playerOutlineColor));
  node.style.setProperty('--player-name-min', TokenStyle.playerNameMin(map.playerNameMin) + 'px');
}
function mapWorldSize({ width, height }, mode) {
  if (mode === 'follow') {
    const actors = mapActors(), map = state.map;
    for (const token of state.tokens) {
      const size = TokenStyle.size(actors.get(token.combatantId)?.tokenSize);
      const { x, y } = MapGeometry.tokenCenter(map, { ...token, size });
      const padding = (Math.max(1, size) / 2 + 1) * map.grid;
      width = Math.max(width, x + padding);
      height = Math.max(height, y + padding);
    }
  }
  return { width, height };
}
const mapImageSize = () => mapArtwork.size() ?? { width: 1600, height: 1100 };
function renderMap() {
  if (detachedPanel && !isPlayerMap) return;
  const m = state.map;
  const img = $('map-image');
  const src = m.image ? assetURL(m.image) : m.demo === false ? null : new URL('assets/demo-map.svg', location.href).href;
  mapArtwork.setSource(src, Math.max(viewport.clientWidth, viewport.clientHeight) * devicePixelRatio);
  const zoom = mapDrawingZoom();
  const dimensions = mapImageSize(), { width, height } = dimensions;
  const mode = mapMode();
  const extent = mapWorldSize(dimensions, mode);
  boardLayout = {
    width: extent.width * zoom, height: extent.height * zoom,
    rotation: (isPlayerMap ? m.playerRotation : null) ?? m.rotation ?? 0, mode, zoom
  };
  img.style.width = `${width * zoom}px`; img.style.height = `${height * zoom}px`;
  const world = $('map-world');
  world.style.width = `${boardLayout.width}px`;
  world.style.height = `${boardLayout.height}px`;
  world.style.setProperty('--token-orientation', `${-boardLayout.rotation}deg`);
  MapGeometry.applyGrid(world, isPlayerMap && m.playerGrid !== undefined ? { ...m, visible: m.playerGrid } : m, zoom);
  world.style.setProperty('--token-name-size', (m.tokenNameSize ?? 12) + 'px');
  if (isPlayerMap) playerTokenStyle(world, m);
  $('zoom-label').textContent = mode === 'follow' ? `${Math.round(zoom * 100)}%` : 'Авто';
  $('fit-map').setAttribute('aria-pressed', String(mode === 'fit'));
  syncMapTokenControls();
  $('player-settings').hidden = !!detachedPanel;
  $('undo-map').disabled = !canUndoMap;
  $('redo-map').disabled = !canRedoMap;
  layoutMap();
  mapScene.render(state, boardLayout, previewTokens, campaignId);
  portalTools?.render(zoom, mapScene.isEditing());
  if (!isPlayerMap) renderNotePins(zoom);
  renderMapTokens(zoom);
  mapTemplates.render(state.templates ?? [], m, boardLayout, state.rules);
  mapWorkbench?.render();
  mapTools?.render();
  if (restoreMapCamera && (mapArtwork.size() || !src)) {
    restoreMapCamera = false;
    if (mapCamera && mode === 'follow') centerMapCamera(mapCamera);
    else viewport.scrollTo(0, 0);
    if (!isPlayerMap) queueMapCamera();
  }
  if (isPlayerMap) paintPlayerMap();
}
function syncMapTokenControls() {
  const countNode = $('token-count');
  if (countNode.textContent !== String(state.tokens.length)) countNode.textContent = state.tokens.length;
  if (!mapTools) return;
  const count = hiddenEnemies().length;
  const reveal = $('reveal-hidden-enemies');
  reveal.hidden = count === 0;
  const label = `Раскрыть врагов (${count})`;
  if (count && reveal.textContent !== label) reveal.textContent = label;
}
function syncPlayerMapStatus() {
  if (detachedPanel) return;
  const indicator = $('map-player-status');
  const live = detached.includes('map') || detached.includes('lan');
  indicator.hidden = !live && !detached.includes('preview');
  const text = playerBlackout ? 'Экран скрыт' : presentation?.image ? 'Игрокам показана иллюстрация' : live ? 'Карта видна игрокам' : 'Предпросмотр карты';
  if (indicator.textContent !== text) indicator.textContent = text;
  const flag = String(live && !playerBlackout);
  if (indicator.dataset.live !== flag) indicator.dataset.live = flag;
}
const tokenPositions = new WeakMap(), tokenMarkup = new WeakMap();
const playerDragTargets = new Map();
const nameDisplayModes = ['always', 'hover', 'off'];
const tokenNameHex = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : '';
function tokenNameAppearance(color, size) {
  const from = tokenNameHex(typeof color === 'string' ? color : color?.from);
  const to = from ? tokenNameHex(color?.to) : '';
  const brightness = value => {
    const rgb = Number.parseInt(value.slice(1), 16);
    return .2126 * (rgb >> 16) + .7152 * (rgb >> 8 & 255) + .0722 * (rgb & 255);
  };
  const light = from && (to ? (brightness(from) + brightness(to)) / 2 : brightness(from)) < 122;
  const paint = color === 'rainbow' ? 'rainbow' : to ? 'gradient' : 'solid';
  const style = [
    from && `--name-ink:${from};`,
    to && `--name-end:${to};`,
    Number.isFinite(size) && `--name-size:${Math.min(36, Math.max(9, Math.round(size)))}px;`,
  ].filter(Boolean).join('');
  return { paint, background: light ? 'light' : 'dark', style };
}
// For coordinate-only edits on the GM map keep portraits, menus and focus
// intact. Player visibility may change behind walls, so re-check it normally.
let lastPaintedTokens;
function moveMasterTokens(before) {
  if (isPlayerMap || draggingToken || lastPaintedTokens !== before.tokens ||
      before.tokens.length !== state.tokens.length || before.mapCombatants !== state.mapCombatants ||
      before.turn !== state.turn || before.nextTurn !== state.nextTurn) return false;
  const nodes = $('map-tokens').children;
  if (nodes.length !== state.tokens.length) return false;
  const moves = [];
  for (let i = 0; i < state.tokens.length; i++) {
    const old = before.tokens[i], token = state.tokens[i];
    if (token === old) continue;
    if (token.combatantId !== nodes[i].dataset.token ||
        Object.keys(token).length !== Object.keys(old).length ||
        Object.keys(token).some(key => key !== 'col' && key !== 'row' && token[key] !== old[key])) return false;
    moves.push([nodes[i], token]);
  }
  for (const [node, { col, row }] of moves) positionToken(node, state.map, col, row, boardLayout.zoom);
  lastPaintedTokens = state.tokens;
  queuePlayerLabels();
  return true;
}
function renderMapTokens(zoom) {
  if (draggingToken) { lastPaintedTokens = null; return; }
  lastPaintedTokens = state.tokens;
  const m = state.map;
  if (selectedTokens.size) {
    const placed = new Set(state.tokens.map(token => token.combatantId));
    for (const id of selectedTokens) if (!placed.has(id)) selectedTokens.delete(id);
    if (!selectedTokens.has(selectedToken)) selectedToken = selectedTokens.values().next().value ?? null;
  }
  const focusedToken = document.activeElement?.dataset.token;
  const actors = mapActors();
  const geometry = MapGeometry.gridGeometry(m);
  const mapNameMode = m.tokenNames ?? 'always';
  const tokens = state.tokens.flatMap(t => {
    const c = actors.get(t.combatantId); if (!c) return [];
    const size = TokenStyle.size(c.tokenSize);
    const cell = previewTokens?.get(t.combatantId) ?? t;
    if (isPlayerMap && !mapScene.tokenVisible(cell, size)) return [];
    const active = state.turn === c.id, selected = selectedTokens.has(c.id), frame = TokenStyle.frameFor(c, t);
    const hidden = !!t.hidden, elevation = TokenStyle.elevation(t.elevation);
    const nameMode = nameDisplayModes.includes(t.nameDisplay) ? t.nameDisplay : mapNameMode;
    const label = typeof t.nameText === 'string' && t.nameText.trim() || c.name;
    const previous = tokenMarkup.get(c);
    if (previous?.active === active && previous.selected === selected && previous.hidden === hidden && previous.elevation === elevation &&
        previous.frame === frame && previous.campaignId === campaignId && previous.nameMode === nameMode && previous.label === label &&
        previous.color === t.nameColor && previous.size === t.nameSize) return [{ id: c.id, html: previous.html, col: cell.col, row: cell.row }];
    const hp = Number.isFinite(c.hp) ? `${c.hp}/${c.maxHp}` : '';
    const hue = hp ? Math.round(122 * Math.max(0, Math.min(1, c.hp / Math.max(1, c.maxHp)))) : 0;
    const height = elevation ? `${elevation > 0 ? '+' : '−'}${mapDistance(Math.abs(elevation))}` : '';
    const look = tokenNameAppearance(t.nameColor, t.nameSize);
    const shownName = !isPlayerMap || nameMode === 'always' ? label : '';
    const shared = (c.sharedFields ?? []).filter(({ value }) => value !== '' && value != null)
      .map(({ label, value }) => label + ' ' + (typeof value === 'boolean' ? value ? '✓' : '—' : value));
    const details = [shownName, hp && `${hp} ${state.rules.health}`, height, ...shared, ...c.effects.map(effect => effect.name)].filter(Boolean).join(' · ');
    const html = `<button class="token ${c.hp === 0 ? 'dead' : ''} ${active ? 'active-turn' : ''} ${selected ? 'selected-token' : ''}" data-token="${c.id}" data-size="${size}" data-name-display="${escapeHTML(nameMode)}" title="${escapeHTML(details + (t.hidden ? ' · Скрыт от игроков' : '') + (isPlayerMap ? '' : ' · Пробел открывает действия'))}" aria-label="${escapeHTML(shownName || 'Жетон')}">
      <span class="token-face">${isPlayerMap ? playerRim(frame) : ''}${avatar(c, 'token-body')}${frameMarkup(frame)}${t.hidden ? '<span class="token-secret" data-pixel-icon="eye" aria-label="Скрыт от игроков"></span>' : ''}
      <span class="token-overhead">
        ${height ? `<span class="token-elevation">${escapeHTML(height)}</span>` : ''}
        <span class="token-name token-name-badge" data-name-paint="${look.paint}" data-name-background="${look.background}" style="${look.style}"><span>${escapeHTML(label)}</span></span>
      </span>
      ${hp || (isPlayerMap && shared.length) ? `<span class="token-caption">
        ${hp ? `<span class="token-hp" style="--hp-hue:${hue}"><i class="token-health-crystal" aria-hidden="true"></i>${hp}</span>` : ''}
        ${isPlayerMap && shared.length ? `<span class="token-public-fields" title="${escapeHTML(shared.join(' · '))}">${escapeHTML(shared.slice(0, 3).join(' · '))}</span>` : ''}
      </span>` : ''}
      ${c.effects.length ? `<span class="token-conditions">${conditionChips(c, true)}</span>` : ''}</span>
    </button>`;
    tokenMarkup.set(c, { active, selected, hidden, elevation, frame, campaignId, nameMode, label,
      color: t.nameColor, size: t.nameSize, html });
    return [{ id: c.id, html, col: cell.col, row: cell.row }];
  });
  const tokenLayer = $('map-tokens');
  renderCards(tokenLayer, tokens, 'token');
  if (isPlayerMap) playerDragTargets.clear();
  for (const node of tokenLayer.children) {
    const id = node.dataset.token;
    node.classList.toggle('next-turn', id === state.nextTurn && id !== state.turn);
    if (isPlayerMap) playerDragTargets.set(id, node);
  }
  for (const [index, { col, row }] of tokens.entries()) {
    const node = tokenLayer.children[index];
    const previous = tokenPositions.get(node);
    if (previous?.col !== col || previous.row !== row || previous.zoom !== zoom ||
        previous.geometry !== geometry) positionToken(node, m, col, row, zoom);
  }
  if (focusedToken) [...$('map-tokens').children].find(token => token.dataset.token === focusedToken)?.focus({ preventScroll: true });
  positionTokenTools();
  if (!isPlayerMap) queuePlayerLabels();
  if (isPlayerMap) {
    const visibleIds = new Set(playerDragTargets.keys());
    renderPlayerTurnOrder(visibleIds);
    queuePlayerLabels();
    const unique = new Map(state.mapCombatants.filter(c => visibleIds.has(c.id)).flatMap(c => c.effects.map(effect => [effect.badge, effect.name])));
    const legend = $('map-condition-legend');
    const content = [...unique].filter(([badge, name]) => badge !== name)
      .map(([badge, name]) => `<span><b>${escapeHTML(badge)}</b> ${escapeHTML(name)}</span>`).join('');
    legend.hidden = !content;
    if (legend.innerHTML !== content) legend.innerHTML = content;
  }
}
function renderPlayerTurnOrder(visibleIds) {
  const bar = $('map-turn-order');
  bar.hidden = !state.round;
  if (bar.hidden) return;
  const order = state.order ?? [];
  const index = Math.max(0, order.indexOf(state.turn));
  const names = mapActors();
  const queue = [...order.slice(index), ...order.slice(0, index)].filter(id => visibleIds.has(id));
  const chips = queue.slice(0, 7).map(id => {
    const actor = names.get(id);
    if (!actor) return '';
    const kind = id === state.turn ? 'current' : id === state.nextTurn ? 'next' : '';
    const label = kind === 'current' ? 'Сейчас' : kind === 'next' ? 'Следующий' : '';
    const initiative = Number.isFinite(actor.initiative) ? `<span class="turn-initiative" title="Инициатива">${actor.initiative}</span>` : '';
    return `<li class="turn-chip ${kind}"${kind === 'current' ? ' aria-current="step"' : ''}>
      ${initiative}${avatar(actor, 'turn-portrait')}<span class="turn-caption">${label ? `<small>${label}</small>` : ''}
      <span class="turn-name" title="${escapeHTML(actor.name)}">${escapeHTML(actor.name)}</span></span>
    </li>`;
  }).join('');
  const remaining = queue.length - 7;
  const more = remaining > 0 ? `<li class="turn-overflow" aria-label="Ещё участников: ${remaining}">+${remaining}</li>` : '';
  const content = `<strong data-pixel-icon="turn">Раунд ${state.round}</strong><ol aria-label="Очередь ходов">${chips}${more}</ol>`;
  if (bar.innerHTML !== content) bar.innerHTML = content;
}
const mediaText = value => String(value ?? '').toLowerCase().replaceAll('ё', 'е');
function mediaFilter(input) {
  const words = mediaText(input.value).trim().split(/\s+/).filter(Boolean);
  return words.length ? title => {
    const value = mediaText(title);
    return words.every(word => value.includes(word));
  } : null;
}
function mediaSearch(name, render) {
  const input = $(name + '-search'), toggle = $('toggle-' + name + '-search');
  toggle.onclick = () => {
    input.hidden = !input.hidden;
    toggle.setAttribute('aria-expanded', String(!input.hidden));
    if (!input.hidden) input.focus();
    else {
      input.value = '';
      render();
      toggle.focus();
    }
  };
  input.oninput = render;
  input.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      toggle.click();
    }
  };
}
mediaSearch('track', renderMusic);
mediaSearch('gallery', renderGalleryImages);
let renderedMusic = {};
function renderMusic() {
  const { folders, tracks, current: trackId } = state.music;
  if (!folders.includes(currentFolder)) currentFolder = folders[0];
  const query = $('track-search').value.trim();
  const folderChanged = renderedMusic.folder !== currentFolder || renderedMusic.folders !== folders || !!renderedMusic.query !== !!query;
  const listChanged = folderChanged || renderedMusic.tracks !== tracks || query !== renderedMusic.query;
  if (folderChanged) {
    $('folders').innerHTML = folders.map(f => `<button class="folder ${!query && f === currentFolder ? 'selected' : ''}" data-folder="${escapeHTML(f)}" data-pixel-icon="folder">${escapeHTML(f)}</button>`).join('');
  }
  if (listChanged) {
    const matches = mediaFilter($('track-search'));
    const selected = tracks.filter(t => matches ? matches(t.title + ' ' + t.folder) : t.folder === currentFolder);
    const menu = new Map();
    const options = folder => {
      if (!menu.has(folder)) menu.set(folder, folders.map(f => `<option${f === folder ? ' selected' : ''}>${escapeHTML(f)}</option>`).join(''));
      return menu.get(folder);
    };
    $('track-list').innerHTML = selected.length ? selected.map(t => {
      const id = escapeHTML(t.id), title = escapeHTML(t.title);
      return `<div class="track">
        <button class="track-play" data-play="${id}" title="Воспроизвести" aria-label="Воспроизвести · ${title}" data-pixel-icon="play"></button>
        <span class="track-title" title="${title}">${title}</span>
        <button class="track-rename" data-rename-track="${id}" title="Переименовать" aria-label="Переименовать · ${title}" data-pixel-icon="pen"></button>
        <select data-move-track="${id}" aria-label="Папка трека">${options(t.folder)}</select>
        <button class="track-delete" data-delete-track="${id}" title="Удалить трек" aria-label="Удалить · ${title}" data-pixel-icon="trash"></button>
      </div>`;
    }).join('') : '<div class="empty-state"><strong>' + (matches ? 'Совпадений нет' : 'В этой папке пока нет треков') + '</strong></div>';
  }
  if (listChanged || renderedMusic.trackId !== trackId) {
    $('track-list').querySelector('.track.current')?.classList.remove('current');
    $('track-list').querySelector(`[data-play="${CSS.escape(trackId ?? '')}"]`)?.closest('.track').classList.add('current');
    if (renderedMusic.trackId !== trackId) seekingTrack = false;
  }
  renderedMusic = { folder: currentFolder, folders, tracks, trackId, query };
  const current = tracks.find(t => t.id === trackId);
  $('current-title').textContent = current?.title || 'Выберите трек';
  $('play-pause').dataset.pixelIcon = state.music.playing ? 'pause' : 'play';
  $('play-pause').setAttribute('aria-label', state.music.playing ? 'Пауза' : 'Воспроизвести');
  $('loop-music').classList.toggle('enabled', state.music.loop);
  if (document.activeElement !== $('volume')) $('volume').value = state.music.volume * 100;
  // One permanent audio owner prevents double playback when the music panel detaches.
  if (!detachedPanel) {
    const audio = $('audio'), reset = state.music.reset || 0;
    const source = current ? assetURL(current.asset) : null;
    const sourceChanged = (audio.dataset.source ?? null) !== source;
    audio.loop = state.music.loop;
    const resetting = audio.dataset.reset !== String(reset);
    if (resetting) {
      if (audio.readyState) audio.currentTime = 0;
      audio.dataset.reset = String(reset);
    }
    if (resetting || sourceChanged || !state.music.playing) cancelMusicFade?.();
    if (!cancelMusicFade) audio.volume = state.music.volume;
    if (!current) {
      if (audio.hasAttribute('src')) { audio.pause(); audio.removeAttribute('src'); audio.load(); delete audio.dataset.source; }
    }
    else {
      if (sourceChanged) { audio.src = source; audio.dataset.source = source; }
      if (resetting && state.music.playing && state.music.fadeIn === reset) {
        audio.volume = 0;
        let frame;
        const startFade = () => {
          const start = performance.now();
          const update = now => {
            const fraction = Math.max(0, Math.min(1, (now - start) / 350));
            audio.volume = state.music.volume * fraction;
            if (fraction < 1) frame = requestAnimationFrame(update);
            else cancelMusicFade = null;
          };
          frame = requestAnimationFrame(update);
        };
        cancelMusicFade = () => {
          audio.removeEventListener('playing', startFade);
          cancelAnimationFrame(frame);
          cancelMusicFade = null;
        };
        if (!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) startFade();
        else audio.addEventListener('playing', startFade, { once: true });
      }
      if (state.music.playing && audio.paused) {
        const context = currentContext();
        const currentTrack = current.id;
        audio.play().catch(error => {
          if (error.name === 'AbortError' || context.expectedCampaignId !== campaignId || state.music.current !== currentTrack) return;
          toast('Не удалось воспроизвести файл. Попробуйте другой формат.');
          dispatch('music:settings', { playing: false }, context);
        });
      }
      else if (!state.music.playing && !audio.paused) audio.pause();
    }
  }
  renderMusicPosition();
}
function trackClock(seconds) {
  const total = Math.floor(seconds);
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
}
function renderMusicPosition() {
  if (!state?.music) return;
  const position = musicPosition?.campaignId === campaignId && musicPosition.trackId === state.music.current ? musicPosition : null;
  const slider = $('music-seek');
  slider.disabled = !(position?.duration > 0);
  slider.max = position?.duration || 1;
  if (!seekingTrack || slider.disabled) slider.value = position?.time || 0;
  const time = trackClock(Number(slider.value)), duration = trackClock(position?.duration || 0);
  if ($('music-time').textContent !== time) $('music-time').textContent = time;
  if ($('music-duration').textContent !== duration) $('music-duration').textContent = duration;
}
function reportMusicPosition() {
  if (!state?.music) return;
  const audio = $('audio');
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  const time = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  musicPosition = { campaignId, trackId: state.music.current, duration, time };
  renderMusicPosition();
  if (detached.includes('music')) api.publishMusicPosition(musicPosition);
}
function seekTrack(request) {
  const audio = $('audio');
  if (!state?.music.current || request.campaignId !== campaignId || request.trackId !== state.music.current ||
      !Number.isFinite(request.time) || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
  audio.currentTime = Math.max(0, Math.min(audio.duration, request.time));
  reportMusicPosition();
}
function renderDetachedPanels() {
  document.querySelectorAll('[data-panel]').forEach(panel =>
    panel.classList.toggle('is-detached', !detachedPanel && panel.dataset.panel !== 'map' &&
      !(panel.dataset.panel === 'characters' && charactersTab !== 'sheets') && detached.includes(panel.dataset.panel)));
}
function renderLayout() {
  const w = $('workspace'), sizes = workspaceSizes();
  w.style.setProperty('--left', sizes.left + '%');
  w.style.setProperty('--middle', sizes.middle + '%');
  w.style.setProperty('--top', sizes.top + '%');
  if (!detachedPanel && w.dataset.mode !== workspaceMode()) {
    w.dataset.mode = workspaceMode();
    $('workspace-modes').hidden = false;
    $('preparation-scenes').hidden = workspaceMode() !== 'preparation';
    document.querySelectorAll('[data-workspace-mode]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.workspaceMode === workspaceMode())));
    selectCharacters(workspaceTabs[workspaceMode()]);
  }
  renderDetachedPanels();
}
async function changeWorkspace(mode) {
  if (!mode || mode === workspaceMode()) return;
  if (expanded) await expandPanel(expanded);
  await dispatch('layout:mode', { mode });
}
$('workspace-modes').addEventListener('click', event => {
  changeWorkspace(event.target.closest('[data-workspace-mode]')?.dataset.workspaceMode);
});
function renderAll() {
  if (isPlayerMap) {
    renderMap();
    renderPresentation();
    return;
  }
  renderLayout(); renderSlots(); renderCombat(); renderMap(); renderMusic(); renderPresentation();
  if ($('bookmarks-dialog').open) renderBookmarks();
  if ($('library-dialog').open) renderLibrary();
  if (charactersTab === 'gallery') renderGallery();
  if (charactersTab === 'notes') storyBoard.render();
  if (!detachedPanel) sessionTools.render();
  requestAnimationFrame(syncRemoteBounds);
}
let mapTransition;
function animateSceneChange() {
  if (ambience.motionReduced()) return;
  mapTransition?.cancel();
  mapTransition = $('map-image').animate([{ opacity: .63 }, { opacity: 1 }], { duration: 170, easing: 'ease-out' });
}
const sentRemoteBounds = new WeakMap();
function syncRemoteBounds() {
  if (isPlayerMap) return;
  const modal = document.body.hasAttribute('data-tutorial-active') || !!document.querySelector('dialog[open]');
  const overlays = [...document.querySelectorAll('#dice-menu:popover-open, #scene-presentation:popover-open, .combat-popover:popover-open, #tutorial-guide:popover-open :is(#tutorial-card, #tutorial-outline:not([hidden]), #tutorial-arrow:not([hidden]))')]
    .map(element => element.getBoundingClientRect());
  document.querySelectorAll('[data-remote-surface]').forEach(el => {
    const failed = reference.pages[el.dataset.remoteSurface]?.failed;
    const panel = el.closest('.panel');
    let bounds = null;
    if (!failed && !modal && !animating && !el.closest('[hidden]') && !panel.classList.contains('is-detached') &&
        (!expanded || panel.dataset.panel === expanded)) {
      const rect = el.getBoundingClientRect();
      const covered = overlays.some(overlay => rect.left < overlay.right && rect.right > overlay.left &&
        rect.top < overlay.bottom && rect.bottom > overlay.top);
      if (!covered) bounds = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    }
    const key = el.dataset.remoteSurface + ':' + (bounds ? Object.values(bounds).join(',') : '');
    if (sentRemoteBounds.get(el) === key) return;
    sentRemoteBounds.set(el, key);
    api.remoteBounds(el.dataset.remoteSurface, bounds);
  });
}
$('scene-presentation').addEventListener('toggle', syncRemoteBounds);
function renderReference() {
  const { tab, kind, pages, tabs } = reference;
  const primary = reference.primary ?? {};
  const ruleSite = document.querySelector('[data-reference-tab="info"]');
  ruleSite.hidden = !primary.info;
  ruleSite.textContent = primary.info?.title ?? 'Справочник';
  ruleSite.dataset.pixelIcon = primary.info?.icon ?? 'book';
  document.querySelector('.info .site-label').textContent = primary.info?.title ?? '';
  const extra = $('reference-extra-tabs'), tabsKey = JSON.stringify(tabs);
  if (tabsKey !== referenceTabsKey) {
    referenceTabsKey = tabsKey;
    extra.hidden = !tabs.length;
    extra.replaceChildren(...tabs.map(entry => {
      const group = document.createElement('div'), open = document.createElement('button'), close = document.createElement('button');
      open.type = close.type = 'button';
      open.dataset.referenceTab = entry.id;
      open.textContent = open.title = entry.title;
      close.dataset.closeReferenceTab = entry.id;
      close.dataset.pixelIcon = 'close';
      close.setAttribute('aria-label', 'Закрыть вкладку ' + entry.title);
      group.append(open);
      if (!entry.pinned) group.append(close);
      return group;
    }));
  }
  for (const button of document.querySelectorAll('[data-reference-tab]')) {
    button.setAttribute('aria-pressed', String(!referenceTablesOpen && button.dataset.referenceTab === tab));
  }
  $('open-random-tables').setAttribute('aria-pressed', String(referenceTablesOpen));
  $('random-tables').hidden = !referenceTablesOpen;
  $('rules-surface').hidden = referenceTablesOpen || kind !== 'info';
  $('web-surface').hidden = referenceTablesOpen || kind !== 'web';
  $('reference-form').hidden = referenceTablesOpen;
  if (referenceTablesOpen) tableTools.render();
  $(kind === 'info' ? 'rules-surface' : 'web-surface').dataset.remoteSurface = tab;
  const links = reference.links ?? [];
  $('reference-links').hidden = referenceTablesOpen || kind !== 'info' || !links.length;
  const referenceIcons = { classes: 'people', races: 'people', spells: 'spark', monsters: 'swords', armor: 'shield',
    weapons: 'swords', gear: 'bag', items: 'spark', conditions: 'heart' };
  const markup = links.map(link =>
    `<button type="button" data-pixel-icon="${link.icon ?? referenceIcons[link.id] ?? 'book'}" data-reference-link="${link.id}">${escapeHTML(link.name ?? link.title)}</button>`).join('');
  if ($('reference-links').innerHTML !== markup) $('reference-links').innerHTML = markup;
  const sheetLinks = $('sheet-reference-links');
  const sheetMarkup = (reference.sheetLinks ?? []).map(link =>
    `<button type="button" data-pixel-icon="${link.icon}" data-sheet-link="${link.id}">${escapeHTML(link.title)}</button>`).join('');
  if (sheetLinks.innerHTML !== sheetMarkup) sheetLinks.innerHTML = sheetMarkup;
  sheetLinks.hidden = !sheetMarkup;
  const sheetTitle = primary.characters?.title ?? 'Листы';
  $('sheet-site-title').textContent = sheetTitle;
  $('open-sheet-site').textContent = 'Открыть ' + sheetTitle;
  $('reference-query').placeholder = kind === 'info' ? 'Поиск по ' + (primary.info?.title ?? 'сайту') : 'Веб-поиск или HTTPS-адрес';
  const page = pages[tab];
  $('reference-zoom').textContent = (page?.zoom ?? 100) + '%';
  $('sheets-zoom').textContent = reference.sheetsZoom + '%';
  const card = dndCardLink(page?.url);
  const drag = $('drag-dnd-card');
  drag.hidden = referenceTablesOpen || !card;
  if (card) {
    drag.textContent = card.kind === 'creature' ? 'В бой' : 'На карту';
    drag.dataset.pixelIcon = card.kind === 'creature' ? 'swords' : 'bag';
    drag.title = card.kind === 'creature' ? 'Добавить или перетащить существо в трекер'
      : 'Добавить или перетащить предмет на карту';
  }
  document.querySelector('[data-reference-nav="back"]').disabled = !page?.canBack;
  document.querySelector('[data-reference-nav="forward"]').disabled = !page?.canForward;
  $('reference-query').title = page?.url || '';
  const message = document.querySelector(`[data-reference-message="${kind}"]`);
  message.textContent = page?.failed ? 'Страница недоступна. Обнови её или открой в браузере.' : kind === 'info' ? primary.info?.title ?? 'Справочник' : 'Поиск в интернете';
  $('save-bookmark').disabled = !page?.bookmarkable;
  syncRemoteBounds();
}
function renderBookmarks() {
  $('bookmarks-empty').hidden = !!state.bookmarks.length;
  $('bookmarks-list').innerHTML = state.bookmarks.map(item => `<div class="bookmark-row">
    <button type="button" class="quiet" data-bookmark="${item.id}" title="${escapeHTML(item.url)}">${escapeHTML(item.title)}</button>
    <button type="button" class="quiet" data-remove-bookmark="${item.id}" aria-label="Удалить закладку: ${escapeHTML(item.title)}" data-pixel-icon="trash"></button>
  </div>`).join('');
}
$('reference-form').onsubmit = async event => {
  event.preventDefault();
  const field = $('reference-query');
  if (field.value.trim()) await result(api.referenceAction('search', field.value));
};
$('open-bookmarks').onclick = () => { renderBookmarks(); openDialog('bookmarks-dialog'); };
$('new-reference-tab').onclick = () => {
  referenceTablesOpen = false;
  renderReference();
  return result(api.referenceAction('new-tab'));
};
$('open-random-tables').onclick = () => {
  referenceTablesOpen = true;
  renderReference();
};
$('save-bookmark').onclick = async () => {
  if ((await result(api.referenceAction('save-bookmark')))?.ok) toast('Страница в закладках');
};
$('open-gemini').onclick = async () => {
  const response = await result(api.referenceAction('gemini', $('reference-query').value));
  if (response?.copied) toast('Вопрос скопирован. Вставь его в Gemini.');
};
async function expandPanel(id, { animate = true } = {}) {
  if (detachedPanel) return result(api.fullscreen());
  const panel = document.querySelector(`[data-panel="${id}"]`);
  const before = animate && !ambience.motionReduced() ? panel.getBoundingClientRect() : null;
  const wasMap = expanded === 'map';
  if (expanded && expanded !== id) document.querySelector(`[data-panel="${expanded}"]`).classList.remove('expanded');
  const opening = expanded !== id;
  expanded = opening ? id : null;
  if (opening && id === 'map') expandedMapMode = 'fill';
  panel.classList.toggle('expanded', opening);
  $('workspace').classList.toggle('has-expanded', opening);
  if (wasMap || expanded === 'map') renderMap();
  if (before) {
    const after = panel.getBoundingClientRect();
    animating = true;
    syncRemoteBounds();
    await panel.animate([{ transformOrigin: '0 0', transform: `translate(${before.x - after.x}px,${before.y - after.y}px) scale(${before.width / after.width},${before.height / after.height})`, opacity: 0.8 }, { transformOrigin: '0 0', transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.75,.25,1)' }).finished.catch(() => {});
    animating = false;
  }
  syncRemoteBounds();
}
async function loadMap(promise) {
  const context = currentContext();
  const r = await result(promise);
  if (r?.asset && (await dispatch('map:image', { image: r.asset }, context))?.ok) {
    if (context.expectedMapId === state.activeMapId) { masterAutoFit = true; renderMap(); }
    toast('Карта загружена');
  }
}
function askText(title, label, hint, callback, submit = 'Добавить', initialValue = '', chooseFog = false) {
  $('text-dialog-title').textContent = title; $('text-dialog-label').textContent = label;
  $('text-dialog-input').value = initialValue; $('text-dialog-input').placeholder = title.includes('YouTube') ? 'https://www.youtube.com/watch?v=…' : '';
  $('text-dialog-hint').textContent = hint; $('text-dialog-submit').textContent = submit; textSubmit = callback;
  $('new-map-fog').hidden = !chooseFog;
  $('new-map-fog-enabled').checked = false;
  openDialog('text-dialog'); $('text-dialog-input').focus();
}
function slotInfo(kind) {
  return kind === 'battle'
    ? { options: state.battleChoices, id: state.activeBattleId, heading: 'Настройки боя', create: 'Новый бой' }
    : { options: state.mapChoices, id: state.activeMapId, heading: 'Настройки карты', create: 'Новая карта' };
}
function syncOptions(select, options, selected) {
  const signature = JSON.stringify(options.map(({ id, title }) => [id, title]));
  if (select.dataset.options !== signature) {
    select.replaceChildren(...options.map(({ id, title }) => new Option(title, id)));
    select.dataset.options = signature;
  }
  select.value = selected ?? '';
}
function renderSlots() {
  for (const kind of ['battle', 'map']) {
    const { options, id } = slotInfo(kind);
    syncOptions($(`${kind}-select`), options, id);
  }
  const floor = $('map-floor'), floors = state.floorChoices ?? [];
  floor.hidden = floors.length < 2;
  syncOptions(floor, floors, state.activeMapId);
}
$('map-floor').onchange = async event => {
  if (!(await dispatch('map:select', { id: event.target.value }))?.ok) renderSlots();
};
$('map-add-floor').onclick = () => {
  const context = currentContext();
  askText('Добавить этаж', 'Название этажа', 'Свяжи этажи инструментом «Переход» в редакторе карты.',
    title => dispatch('map:floor-add', { title }, context));
};
for (const kind of ['battle', 'map']) {
  $(`${kind}-select`).onchange = async e => {
    const response = await dispatch(`${kind}:select`, { id: e.target.value });
    if (!response?.ok) renderSlots();
  };
  $(`create-${kind}`).onclick = () =>
    askText(slotInfo(kind).create, 'Название', '', title => dispatch(`${kind}:create`, {
      title, fog: kind === 'map' && $('new-map-fog-enabled').checked,
    }), 'Создать', '', kind === 'map');
  $(`manage-${kind}`).onclick = () => {
    const { options, id, heading } = slotInfo(kind);
    const entry = options.find(item => item.id === id);
    managedSlot = { kind, id, context: currentContext() };
    $('slot-title').textContent = heading;
    $('slot-name').value = entry.title;
    $('linked-map-field').hidden = kind !== 'battle';
    $('slot-hint').textContent = kind === 'battle' ? 'Копия перенесёт участников с полными ХП и начнётся с первого раунда.'
      : 'Копия сохранит изображение, сетку, стены, двери и свет. Жетоны можно расставить заново.';
    $('delete-slot').disabled = options.length <= 1;
    if (kind === 'battle') {
      syncOptions($('linked-map'), [{ id: '', title: 'Не переключать карту' }, ...state.mapChoices], entry.linkedMapId);
    }
    openDialog('slot-dialog');
  };
}
$('slot-form').onsubmit = async e => {
  e.preventDefault();
  const { kind, context } = managedSlot;
  const response = await dispatch(`${kind}:save`, { title: $('slot-name').value, linkedMapId: $('linked-map').value }, context);
  if (response?.ok) closeDialog($('slot-dialog'));
};
$('duplicate-slot').onclick = async () => {
  const { kind, context } = managedSlot;
  const name = $('slot-name').value.trim();
  const response = await dispatch(`${kind}:duplicate`, { title: name ? name + ' · копия' : '' }, context);
  if (response?.ok) closeDialog($('slot-dialog'));
};
$('delete-slot').onclick = async () => {
  const { kind, id } = managedSlot;
  const message = kind === 'battle'
    ? 'Удалить бой, его участников и их жетоны со всех карт?'
    : 'Удалить карту, её настройки и расстановку жетонов?';
  if (await askConfirmation(message) && (await dispatch(`${kind}:remove`, { id }))?.ok) closeDialog($('slot-dialog'));
};
document.addEventListener('click', async e => {
  const button = e.target.closest('button'); if (!button) return;
  if (button.hasAttribute('data-close-dialog')) closeDialog(button.closest('dialog'));
  else if (button.dataset.detach) { if (detachedPanel) await result(api.dock()); else await result(api.detach(button.dataset.detach)); }
  else if (button.dataset.focus) await result(api.detach(button.dataset.focus));
  else if (button.dataset.expand) await expandPanel(button.dataset.expand);
  else if (button.dataset.remote) { const [id, action] = button.dataset.remote.split(':'); await result(api.remoteAction(id, action)); }
  else if (button.dataset.referenceNav) await result(api.referenceAction(button.dataset.referenceNav));
  else if (button.dataset.referenceTab) {
    referenceTablesOpen = false;
    renderReference();
    await result(api.referenceAction('tab', button.dataset.referenceTab));
  }
  else if (button.dataset.closeReferenceTab) await result(api.referenceAction('close-tab', button.dataset.closeReferenceTab));
  else if (button.dataset.referenceLink) await result(api.referenceAction(e.ctrlKey || e.metaKey ? 'shortcut-tab' : 'shortcut', button.dataset.referenceLink));
  else if (button.dataset.sheetLink) await result(api.remoteAction('characters', 'shortcut', button.dataset.sheetLink));
  else if (button.dataset.bookmark) {
    closeDialog($('bookmarks-dialog'));
    await result(api.referenceAction('bookmark', button.dataset.bookmark));
  }
  else if (button.dataset.removeBookmark) await result(api.referenceAction('remove-bookmark', button.dataset.removeBookmark));
  else if (button.dataset.conditions) openConditions(button.dataset.conditions);
  else if (button.dataset.initiative) {
    const actor = state.combatants.find(c => c.id === button.dataset.initiative);
    const context = currentContext();
    if (actor) askText('Инициатива', 'Результат броска', actor.name,
      value => dispatch('combat:initiative', { id: actor.id, value }, context), 'Сохранить', String(actor.initiative ?? ''));
  }
  else if (button.dataset.orderId) await dispatch('combat:move', { id: button.dataset.orderId, delta: Number(button.dataset.orderDelta) });
  else if (button.dataset.rollActor) await dispatch('combat:roll-initiative', { id: button.dataset.rollActor });
  else if (button.dataset.rollRole) await dispatch('combat:roll-initiative', { role: button.dataset.rollRole }, initiativeContext);
  else if (button.dataset.previewPortrait) showImagePreview({ source: 'portrait', id: button.dataset.previewPortrait });
  else if (button.dataset.galleryId !== undefined) {
    selectedImage = button.dataset.galleryId; renderGallery();
    button.focus({ preventScroll: true });
  }
  else if (button.dataset.recent !== undefined) showImagePreview(recentImages[Number(button.dataset.recent)]);
  else if (button.dataset.tokenAdd) {
    await beginPlacement('actor', button.dataset.tokenAdd);
  }
  else if (button.dataset.tokenRemove) {
    const id = button.dataset.tokenRemove;
    if (e.shiftKey) await result(api.showToken(id));
    else askRemoveToken(id);
  }
  else if (button.dataset.libraryBattle) await dispatch('library:deploy', { id: button.dataset.libraryBattle });
  else if (button.dataset.libraryMap) {
    closeDialog($('library-dialog'));
    await beginPlacement('template', button.dataset.libraryMap);
  }
  else if (button.dataset.libraryEdit) {
    const entry = state.library.find(item => item.id === button.dataset.libraryEdit);
    if (entry) openCombatantEditor(entry, true);
  }
  else if (button.dataset.libraryRemove) {
    if (await askConfirmation('Заготовка исчезнет из библиотеки. Уже добавленные в бои участники останутся.')) await dispatch('library:remove', { id: button.dataset.libraryRemove });
  }
  else if (button.dataset.edit) openCombatantEditor(state.combatants.find(c => c.id === button.dataset.edit));
  else if (button.dataset.duplicate) await dispatch('combatant:duplicate', { id: button.dataset.duplicate });
  else if (button.dataset.remove) {
    const id = button.dataset.remove, actor = state.combatants.find(item => item.id === id);
    const context = currentContext();
    if (actor && await askConfirmation('Участник «' + actor.name + '» исчезнет из боя, а его жетоны со всех карт.')) {
      await dispatch('combatant:remove', { id }, context);
    }
  }
  else if (button.dataset.folder) {
    $('track-search').value = '';
    currentFolder = button.dataset.folder;
    renderMusic();
  }
  else if (button.dataset.play) await dispatch('music:play', { id: button.dataset.play });
  else if (button.dataset.renameTrack) {
    const track = state.music.tracks.find(item => item.id === button.dataset.renameTrack);
    if (track) askText('Переименовать трек', 'Название', '', title => dispatch('music:rename', { id: track.id, title }), 'Сохранить', track.title);
  }
  else if (button.dataset.deleteTrack) {
    const id = button.dataset.deleteTrack, track = state.music.tracks.find(item => item.id === id);
    if (track && await askConfirmation('Трек «' + track.title + '» исчезнет из плеера, сцен и событий боя.')) {
      await dispatch('music:remove', { id });
    }
  }
});
const storyBoard = createStoryBoard({ getStory: () => state?.story, dispatch, openDialog, closeDialog, assetURL, imageDraft: noteDraft,
  pinNote: note => beginNotePlacement(note) });
function selectCharacters(tab) {
  if (tab === 'sheets' && !reference.primary?.characters) tab = 'gallery';
  charactersTab = tab;
  if (!detachedPanel) workspaceTabs[workspaceMode()] = tab;
  for (const [id, panel] of [['sheets', 'sheet-content'], ['gallery', 'gallery'], ['notes', 'story']]) {
    const selected = id === tab;
    $(`show-${id}`).setAttribute('aria-pressed', String(selected));
    $(panel).hidden = !selected;
  }
  renderDetachedPanels();
  if (tab === 'gallery') renderGallery();
  if (tab === 'notes') storyBoard.render();
  syncRemoteBounds();
}
function renderCampaignSites() {
  const site = reference.primary?.characters;
  $('show-sheets').hidden = !site;
  $('show-sheets').dataset.pixelIcon = site?.icon ?? 'people';
  if (!site && charactersTab === 'sheets') selectCharacters('gallery');
  renderReference();
}
if (!detachedPanel) createCampaignSetup({ getState: () => state, dispatch, context: currentContext, openDialog, closeDialog });
const systemEditor = !detachedPanel ? createSystemEditor({ getState: () => state, dispatch, context: currentContext, openDialog, closeDialog, toast }) : null;
if (!isPlayerMap) createSystemChecks({ getRules: () => state.rules, getActor: () => mapActors().get(selectedToken),
  openDialog, playSound: () => result(api.soundDice()), toast });
const tableTools = !isPlayerMap ? createTableTools({
  getState: () => state, dispatch, context: currentContext, openDialog, closeDialog, toast,
  playSound: () => result(api.soundDice()),
  openSource: id => result(api.referenceAction('table-source', id)),
  async note(title, body) {
    if (!(await dispatch('story:save', { title, body }))?.ok) return false;
    toast('Карточка добавлена в заметки');
    return true;
  },
  follow: (kind, id) => kind === 'npc' ? dispatch('library:deploy', { id })
    : detachedPanel ? dispatch('scene:open', { id }) : sessionTools.openScene(state.scenes.find(scene => scene.id === id)),
}) : null;
async function openStoryNote(id) {
  if (!state.story.notes.some(note => note.id === id)) return;
  if (!detachedPanel && detached.includes('characters') &&
      (await result(api.workspaceCommand({ panel: 'characters', command: 'note', id })))?.sent) return;
  if (expanded && expanded !== 'characters') await expandPanel(expanded, { animate: false });
  selectCharacters('notes');
  storyBoard.reveal(id);
}
const openCheckpoints = createCheckpoints({
  currentContext, getCampaigns: () => campaignChoices, campaign: api.campaign, openDialog, closeDialog, toast
});
const openParty = createPartyTransfer({
  getState: () => state, currentContext, openDialog, closeDialog, dispatch, preview: api.partyPreview,
  sceneOpened: entry => sessionTools.sceneOpened(entry), assetURL, toast
});
const sessionTools = createSessionTools({
  openParty, openCheckpoints, checkCampaign: api.campaignCheck, openPage: id => openBookPage?.(id),
  getState: () => state, getCampaigns: () => ({ profiles: campaignChoices, active: campaignId }),
  dispatch, campaign: api.campaign, openDialog, closeDialog, askText, showNote: openStoryNote,
  present: presentImage, imageURL: galleryURL, assetURL, previewMap: api.portalMapPreview,
});
let openBookPage;
const campaignTools = createCampaignTools({
  getState: () => state, getContext: currentContext, dispatch, search: api.campaignSearch,
  quickActions: quickSearchActions,
  eventMapDoors: api.eventMapDoors, pickEventCells: detachedPanel ? null : pickEventCells,
  openDialog, closeDialog, askText,
  async navigate(entry) {
    if (entry.kind === 'page') return openBookPage?.(entry.id, entry.query);
    if (entry.kind === 'gallery') return showImagePreview({ source: 'gallery', id: entry.id });
    if (entry.kind === 'track') return dispatch('music:play', { id: entry.id });
    if (entry.kind === 'template') {
      const item = state.library.find(template => template.id === entry.id);
      if (item) openCombatantEditor(item, true);
      return;
    }
    if (entry.kind === 'scene') return sessionTools.openScene(state.scenes.find(scene => scene.id === entry.id));
    if (entry.kind === 'note') {
      return openStoryNote(entry.id);
    }
    const action = entry.kind === 'map' ? 'map:select' : 'battle:select';
    if (!(await dispatch(action, { id: entry.parentId ?? entry.id }))?.ok) return;
    if (entry.kind === 'map') {
      if (expanded && expanded !== 'map') await expandPanel(expanded);
      viewport.focus({ preventScroll: true });
    } else if (entry.kind === 'actor') {
      const sent = !detachedPanel && detached.includes('combat') &&
        (await result(api.workspaceCommand({ panel: 'combat', command: 'actor', id: entry.id })))?.sent;
      if (!sent) await focusCombatant(entry.id);
    }
  }
});
function quickSearchActions() {
  const actions = [
    [state.fog.enabled ? 'Рассеять туман войны' : 'Включить туман войны', 'обзор fog', () => runShortcut('fog'), true],
    ['Следующий ход', 'бой очередь раунд', () => runShortcut('next-turn'), true],
    ['Экран игроков', 'показать карту второй монитор', () => document.querySelector('[data-detach="map"]').click(), true],
    ['Бросить кубики', 'кости d20', () => runShortcut('dice'), true],
    [$('toggle-master-marks')?.textContent || 'Метки мастера', 'чистая карта звуки метки переходы заметки', () => $('toggle-master-marks')?.click()],
    ['Перед игрой', 'проверка кампании файлы ссылки подготовка', () => $('open-campaign-check').click(), true],
    ['Точки сохранения', 'сохранить архив копия откатить восстановить кампанию', () => openCheckpoints(), true],
    ['Перенести отряд', 'герои игроки бой состояния здоровье', () => openParty()],
    ['Книга приключения', 'главы закладки страницы развороты сюжет', () => openBookPage?.()],
    ['Готовые карты', 'заготовки батлмапы', () => $('open-battlemaps').click()],
    ['Настроить сетку', 'клетки масштаб', () => $('map-settings').click()],
    ['Открыть заметки', 'сюжет доска', () => showWorkspaceNotes()],
    ['Открыть заготовки', 'библиотека персонажи мобы', () => $('open-library').click()],
    ['Открыть заготовки локаций', 'галерея картинки иллюстрации заставки', () => showLocationLibrary()],
    ['Режим «Ведение»', 'бой карта', () => changeWorkspace('game')],
    ['Режим «Подготовка»', 'раскладка кампания', () => changeWorkspace('preparation')],
    ['Воспроизвести музыку или поставить на паузу', 'трек музыка', () => runShortcut('music')],
    ['Остановить фоновые звуки', 'саундпад стоп', () => soundTools?.trigger('stop-ambient')],
  ];
  return [
    ...actions.map(([title, keywords, run, suggested]) => ({ kind: 'action', title, keywords, run, suggested })),
    ...(soundTools?.entries() ?? []).map(sound => ({ kind: 'sound', title: sound.title,
      detail: [sound.category, sound.loop && 'Цикл'].filter(Boolean).join(' · '), run: () => soundTools.trigger(sound.id) })),
  ];
}
async function showWorkspaceNotes() {
  if (expanded && expanded !== 'characters') await expandPanel(expanded);
  selectCharacters('notes');
  $('story-viewport').focus({ preventScroll: true });
}
async function showLocationLibrary() {
  if (expanded && expanded !== 'characters') await expandPanel(expanded);
  selectCharacters('gallery');
  selectGallerySection('locations');
  $('location-category').focus();
}
const locationGallery = isPlayerMap ? null : createLocationGallery({
  getPresentation: () => presentation,
  openPreview: id => showImagePreview({ source: 'location', id }),
  present: id => presentImage({ source: 'location', id }),
  getWelcome: ambience.welcomeIllustration,
  setWelcome: id => {
    toast(ambience.setWelcomeIllustration(id) ? 'Иллюстрация выбрана для приветствия' : 'Не удалось сохранить заставку');
  },
});
function selectGallerySection(section) {
  gallerySection = section;
  const builtIn = section === 'locations';
  $('gallery-imported').hidden = builtIn;
  $('location-tools').hidden = !builtIn;
  $('location-library').hidden = !builtIn;
  $('gallery-show-images').setAttribute('aria-pressed', String(!builtIn));
  $('gallery-show-locations').setAttribute('aria-pressed', String(builtIn));
  $('gallery-scroll').scrollTop = 0;
  renderGallery();
}
function selectedGalleryImage() {
  return state.gallery.find(item => item.id === selectedImage);
}
let renderedRecent, renderedGallery;
function renderGallery() {
  if (!state) return;
  if (gallerySection === 'images') renderGalleryImages();
  else locationGallery.render();
  if (renderedRecent === recentImages) return;
  renderedRecent = recentImages;
  $('gallery-history').hidden = !recentImages.length;
  $('gallery-recent').innerHTML = recentImages.map((entry, index) => `<button class="gallery-tile" data-recent="${index}" title="${escapeHTML(entry.title)}">
      <img src="${galleryURL(entry, true)}" alt="" loading="lazy"><span>${escapeHTML(entry.title)}</span>
    </button>`).join('');
}
function renderGalleryImages() {
  const query = $('gallery-search').value.trim();
  const list = $('gallery-list');
  const rebuild = renderedGallery?.items !== state.gallery || renderedGallery.query !== query || renderedGallery.campaign !== campaignId;
  if (rebuild) {
    const matches = mediaFilter($('gallery-search'));
    const images = matches ? state.gallery.filter(entry => matches(entry.title)) : state.gallery;
    list.innerHTML = images.map(entry => `<button class="gallery-tile" data-gallery-id="${escapeHTML(entry.id)}"
      aria-pressed="false" title="${escapeHTML(entry.title)}">
      <img src="${assetURL(entry.image, true)}" alt="" loading="lazy" decoding="async"><span>${escapeHTML(entry.title)}</span>
    </button>`).join('');
    renderedGallery = { items: state.gallery, query, campaign: campaignId, images, selected: null };
  }
  const { images } = renderedGallery;
  const item = images.find(entry => entry.id === selectedImage) || images[0];
  selectedImage = item?.id ?? null;
  if (renderedGallery.selected !== selectedImage) {
    list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    if (selectedImage) list.querySelector(`[data-gallery-id="${CSS.escape(selectedImage)}"]`)?.setAttribute('aria-pressed', 'true');
    renderedGallery.selected = selectedImage;
  }
  $('gallery-empty').hidden = !!state.gallery.length;
  $('gallery-no-matches').hidden = !state.gallery.length || !!item;
  $('gallery-preview').hidden = !item;
  if (item) {
    const image = $('gallery-image'), url = assetURL(item.image);
    if (image.src !== url) image.src = url;
    $('gallery-title').textContent = item.title;
    $('gallery-title').title = item.title;
    const showing = presentation?.source === 'gallery' && presentation.id === item.id;
    $('present-gallery').textContent = showing ? 'На экране игроков' : 'Показать игрокам';
    $('present-gallery').disabled = showing;
  } else $('gallery-image').removeAttribute('src');
}
ambience.fadeImage($('gallery-image'));
ambience.fadeImage($('location-image'));
ambience.fadeImage($('presented-image'));
function renderPresentation() {
  $('adventure-book-dialog')?.dispatchEvent(new Event('presentationchange'));
  $('display-label').hidden = isPlayerMap || !presentation;
  $('return-map').hidden = isPlayerMap || !presentation;
  if (presentation && !isPlayerMap) $('display-label').textContent = `Игрокам: ${presentation.title}`;
  if (!isPlayerMap) return;
  $('player-art').hidden = !presentation;
  const image = $('presented-image');
  const caption = $('player-scene-caption');
  if (caption.textContent !== (presentation?.caption ?? '')) {
    caption.textContent = presentation?.caption ?? '';
    if (presentation?.caption && !ambience.motionReduced()) {
      caption.getAnimations().forEach(animation => animation.cancel());
      caption.animate([{ opacity: 0, transform: 'translate(-50%, 8px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }],
        { duration: 270, easing: 'ease-out' });
    }
  }
  caption.hidden = !presentation?.caption;
  if (presentation) {
    const url = galleryURL(presentation);
    if (image.src !== url) image.src = url;
  } else image.removeAttribute('src');
  document.body.classList.toggle('showing-art', !!presentation);
  document.body.classList.toggle('showing-location', presentation?.source === 'location');
}
function showImagePreview(ref) {
  if (!ref) return;
  let image;
  if (ref.source === 'location') image = Locations.get(ref.id);
  else if (ref.source === 'gallery') image = state.gallery.find(item => item.id === ref.id);
  else image = state.combatants.find(combatant => combatant.id === ref.id) ?? ref;
  if (!image?.image) return;
  previewImage = ref;
  $('image-dialog-title').textContent = image.title ?? image.name;
  $('image-dialog-preview').src = galleryURL({ ...ref, image: image.image });
  $('image-dialog').toggleAttribute('data-location', ref.source === 'location');
  openDialog('image-dialog');
}
async function presentImage(ref) {
  const response = await result(api.showPlayers(ref.source, ref.id, ref.caption, campaignId));
  if (response?.ok && response.covered && ref.source !== 'map') toast('Сними затемнение в настройках экрана игроков, чтобы показать изображение');
  return response?.ok;
}
async function importGallery(promise) {
  const image = await result(promise);
  if (!image?.asset) return;
  const saved = await dispatch('gallery:add', { image: image.asset, title: image.title });
  if (saved?.id) {
    $('gallery-search').value = '';
    selectedImage = saved.id;
    if (charactersTab === 'gallery') selectGallerySection('images');
  }
}
$('show-sheets').onclick = () => selectCharacters('sheets');
$('show-gallery').onclick = () => selectCharacters('gallery');
$('show-notes').onclick = () => selectCharacters('notes');
$('gallery-show-images').onclick = () => selectGallerySection('images');
$('gallery-show-locations').onclick = () => selectGallerySection('locations');
addEventListener('welcome-illustration-changed', () => {
  if (charactersTab === 'gallery' && gallerySection === 'locations') locationGallery?.render();
});
$('import-gallery').onclick = () => importGallery(api.importFile('image'));
$('paste-gallery').onclick = () => importGallery(api.pasteImage());
$('gallery').addEventListener('dragover', e => e.preventDefault());
$('gallery').addEventListener('drop', async e => {
  e.preventDefault();
  // Read the complete FileList before awaiting, as drag data then expires.
  for (const file of [...e.dataTransfer.files]) await importGallery(api.importDrop(file, 'image'));
});
$('present-gallery').onclick = () => { if (selectedImage) presentImage({ source: 'gallery', id: selectedImage }); };
$('enlarge-gallery').onclick = () => showImagePreview({ source: 'gallery', id: selectedImage });
$('present-preview').onclick = async () => {
  if (previewImage && await presentImage(previewImage)) closeDialog($('image-dialog'));
};
$('rename-gallery').onclick = () => {
  const item = selectedGalleryImage();
  if (item) askText('Переименовать изображение', 'Название', '', title =>
    dispatch('gallery:rename', { id: item.id, title }), 'Сохранить', item.title);
};
$('remove-gallery').onclick = async () => {
  const item = selectedGalleryImage();
  if (item && await askConfirmation('Иллюстрация «' + item.title + '» исчезнет из галереи и очередей показа.')) {
    await dispatch('gallery:remove', { id: item.id });
  }
};
$('return-map').onclick = () => presentImage({ source: 'map' });
function renderLibrary() {
  $('library-empty').hidden = !!state.library.length;
  $('library-list').innerHTML = state.library.map(entry => `
    <div class="library-entry">${avatar(entry)}<div class="library-name">
      <b>${escapeHTML(entry.name)}</b><small>${escapeHTML(combatRoles[entry.role])} · ${entry.maxHp} ХП</small>
    </div>
    <button type="button" data-library-battle="${entry.id}" data-pixel-icon="swords">В бой</button>
    <button type="button" data-library-map="${entry.id}" data-pixel-icon="map">На карту</button>
    <button type="button" class="card-menu" data-library-edit="${entry.id}" aria-label="Редактировать заготовку" data-pixel-icon="pen"></button>
    <button type="button" class="card-menu" data-library-remove="${entry.id}" aria-label="Удалить заготовку" data-pixel-icon="trash"></button>
    </div>`).join('');
}
$('open-library').onclick = () => { renderLibrary(); openDialog('library-dialog'); };
$('create-character-template').onclick = () => openCombatantEditor(null, true);
function askRemoveToken(id) {
  const actor = state.mapCombatants.find(entry => entry.id === id);
  if (!actor) return;
  removal = { id, context: currentContext() };
  $('remove-token-name').textContent = actor.name;
  openDialog('remove-token-dialog');
}
$('confirm-remove-token').onclick = () => {
  const { id, context } = removal;
  closeDialog($('remove-token-dialog'));
  dispatch('token:remove', { id }, context);
};
async function importLss(file, template = false, fromClipboard = false) {
  if (readingCharacter) return;
  const context = currentContext();
  readingCharacter = true;
  try {
    const response = await result(api.importLss(file, { ...context, template, fromClipboard }));
    if (!response?.ok || context.expectedCampaignId !== campaignId ||
        !template && context.expectedBattleId !== state.activeBattleId) return;
    if (template && $('library-dialog').open) closeDialog($('library-dialog'));
    else if (document.querySelector('dialog[open]')) return;
    openCombatantEditor(response.actor, template, response);
  } finally {
    readingCharacter = false;
  }
}
function dndCardLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || (url.hostname !== 'dnd.su' && !url.hostname.endsWith('.dnd.su'))) return null;
    const section = /^\/(bestiary|items)\/\d+[\w-]*\/?$/.exec(url.pathname)?.[1];
    if (section) return { url: url.href, kind: section === 'bestiary' ? 'creature' : 'item' };
  } catch { /* The current reference page might not have a URL yet. */ }
  return null;
}
function droppedDndLink(data, kind) {
  const html = data.getData('text/html');
  const href = html && new DOMParser().parseFromString(html, 'text/html').querySelector('a[href]')?.getAttribute('href');
  const candidates = [data.getData('text/uri-list'), data.getData('text/plain'), href ?? ''].join('\n').split(/\r?\n/);
  return candidates.map(line => dndCardLink(line.trim())).find(card => card?.kind === kind)?.url;
}
async function readDndCard(link, kind) {
  const response = await result(api.readDndCard(link, kind));
  if (!response?.ok) return null;
  const document = new DOMParser().parseFromString(response.html, 'text/html');
  const heading = document.querySelector('meta[property="og:title"]')?.content ?? document.title;
  const name = heading.split(/\s+[/—]\s+/)[0].trim().slice(0, 120);
  if (!name) return toast('Не удалось прочитать название карточки dnd.su');
  const item = { name };
  if (kind === 'creature') {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const words = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.closest('script,style')) words.push(walker.currentNode.data);
    }
    const text = words.join(' ').replace(/\s+/g, ' ').replaceAll('−', '-');
    const hp = /Хиты\s*:?\s*(\d+)/iu.exec(text);
    if (!hp) return toast('В карточке dnd.su не найдены ХП существа');
    const stats = text.slice(hp.index, hp.index + 1000);
    const initiative = /Инициатива\s*:?\s*([+-]?\s*\d+)/iu.exec(text.slice(Math.max(0, hp.index - 260), hp.index + 160));
    const dex = /\sЛов(?:кость)?\s+(\d+)/iu.exec(stats);
    item.maxHp = Number(hp[1]);
    item.initiativeBonus = initiative ? Number(initiative[1].replace(/\s/g, '')) : dex ? Math.floor((Number(dex[1]) - 10) / 2) : 0;
    item.role = 'enemy';
  }
  const cover = document.querySelector('meta[property="og:image"]')?.content;
  const illustration = cover?.includes('/gallery/') ? cover : document.querySelector('img.gallery-image')?.getAttribute('src');
  if (illustration) {
    try { item.image = (await api.readDndIcon(new URL(illustration, response.source).href))?.asset; }
    catch { /* The card remains usable without a portrait. */ }
  }
  return item;
}
async function importDndCreature(link) {
  const context = currentContext();
  const actor = await readDndCard(link, 'creature');
  if (actor && (await dispatch('combatant:add', actor, context))?.ok) toast(`${actor.name} добавлен из dnd.su`);
}
const currentDndCard = () => dndCardLink(reference.pages[reference.tab]?.url);
$('drag-dnd-card').addEventListener('dragstart', event => {
  const card = currentDndCard();
  if (!card) { event.preventDefault(); return; }
  event.dataTransfer.setData('text/uri-list', card.url);
  event.dataTransfer.setData('text/plain', card.url);
  event.dataTransfer.effectAllowed = 'copy';
});
$('drag-dnd-card').onclick = async () => {
  const card = currentDndCard();
  if (!card) return;
  if (card.kind === 'creature') return importDndCreature(card.url);
  // A detached reference window can still pass the link to the main window by dragging it.
  if (detachedPanel) return toast('Перетащи кнопку «На карту» на карту мастера');
  const context = currentContext();
  const item = await readDndCard(card.url, 'item');
  if (!item || context.expectedMapId !== state.activeMapId) return;
  await beginItemPlacement(item, context);
};
$('import-lss').onclick = () => importLss();
$('paste-lss').onclick = () => importLss(null, false, true);
$('library-import-lss').onclick = () => importLss(null, true);
$('library-paste-lss').onclick = () => importLss(null, true, true);
const combatContent = document.querySelector('.combat-content');
combatContent.addEventListener('dragover', event => {
  if (event.dataTransfer.types.some(type => ['Files', 'text/uri-list', 'text/plain', 'text/html'].includes(type))) event.preventDefault();
});
combatContent.addEventListener('drop', async event => {
  const link = droppedDndLink(event.dataTransfer, 'creature');
  const file = event.dataTransfer.files[0];
  if (!link && !file?.name.toLowerCase().endsWith('.json')) return;
  event.preventDefault();
  if (link) await importDndCreature(link);
  else importLss(file);
});
const libraryDialog = $('library-dialog');
libraryDialog.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
libraryDialog.addEventListener('drop', event => {
  const file = event.dataTransfer.files[0];
  if (!file?.name.toLowerCase().endsWith('.json')) return;
  event.preventDefault();
  importLss(file, true);
});
document.addEventListener('paste', event => {
  if (!state || isPlayerMap || textField(event.target)) return;
  const template = libraryDialog.open;
  if (!template && (document.querySelector('dialog[open]') || !event.target.closest('.combat'))) return;
  const file = [...event.clipboardData.files].find(item => item.name.toLowerCase().endsWith('.json'));
  const content = event.clipboardData.getData('text/plain').trimStart();
  if (!file && !content.startsWith('{')) return;
  event.preventDefault();
  importLss(file, template, !file);
});
$('combat-list').addEventListener('dragstart', event => {
  const card = event.target.closest('.combat-card');
  if (!card) return;
  event.dataTransfer.setData(tokenDragType, JSON.stringify({ kind: 'actor', id: card.dataset.id, ...currentContext() }));
  event.dataTransfer.effectAllowed = 'copyMove';
});

const tokenFramePicker = $('token-frame-picker'), tokenFrameOptions = $('token-frame-options');
const tokenFrameSearch = $('token-frame-search');
function setTokenFrame(id) {
  const [key, name] = TokenStyle.frame(id);
  $('combatant-form').elements.tokenFrame.value = id ? key : '';
  $('token-frame-label').textContent = id ? name : 'Автоматически';
  $('automatic-token-frame').setAttribute('aria-pressed', String(!id));
  tokenFrameOptions.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
  if (id) tokenFrameOptions.querySelector(`[data-frame="${key}"]`)?.setAttribute('aria-pressed', 'true');
}
const frameSearchText = value => value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
function filterTokenFrames() {
  const query = frameSearchText(tokenFrameSearch.value);
  let count = 0;
  for (const button of tokenFrameOptions.children) {
    const matches = frameSearchText(button.title).includes(query);
    button.toggleAttribute('hidden', !matches);
    count += Number(matches);
  }
  tokenFrameOptions.scrollTop = 0;
  $('token-frame-count').value = `${count} / ${TokenStyle.frames.length}`;
  $('token-frame-empty').hidden = count !== 0;
}
tokenFramePicker.addEventListener('toggle', () => {
  if (!tokenFramePicker.open) return;
  if (!tokenFrameOptions.children.length) {
    tokenFrameOptions.innerHTML = TokenStyle.frames.map(([id, name]) =>
      `<button type="button" data-frame="${id}" title="${name}" aria-label="${name}" aria-pressed="false">${frameMarkup(id)}</button>`).join('');
    setTokenFrame($('combatant-form').elements.tokenFrame.value);
  }
  filterTokenFrames();
});
$('automatic-token-frame').onclick = () => setTokenFrame(null);
tokenFrameSearch.oninput = filterTokenFrames;
tokenFrameSearch.onkeydown = event => { if (event.key === 'Enter') event.preventDefault(); };
tokenFrameOptions.onclick = event => {
  const choice = event.target.closest('button[data-frame]');
  if (choice) setTokenFrame(choice.dataset.frame);
};
function openCombatantEditor(combatant, template = false, imported = null) {
  const form = $('combatant-form');
  form.reset();
  form.elements.tokenSize.value = TokenStyle.size(combatant?.tokenSize);
  form.elements.visionFeet.value = TokenStyle.vision(combatant?.visionFeet);
  $('actor-vision-label').value = mapDistance(form.elements.visionFeet.value);
  $('current-health-label').textContent = 'Текущее значение · ' + state.rules.health;
  $('max-health-label').textContent = 'Максимум · ' + state.rules.health;
  const resource = state.rules.resource;
  $('actor-resource-fields').hidden = !resource;
  $('current-resource-label').textContent = resource;
  $('max-resource-label').textContent = 'Максимум · ' + resource;
  form.elements.resource.value = combatant?.resource ?? '';
  form.elements.maxResource.value = combatant?.maxResource ?? '';
  setTokenFrame(combatant && TokenStyle.manualFrame(combatant) ? combatant.tokenFrame : null);
  tokenFramePicker.open = false;
  importedCharacter = imported;
  editingCombatant = template ? null : combatant?.id ?? null;
  editingTemplate = template ? combatant?.id ?? '' : null;
  editingContext = currentContext();
  portraitDraft.reset([combatant?.image]);
  form.elements.role.value = combatant?.role ?? 'enemy';
  form.elements.initiativeBonus.value = Math.max(-50, Math.min(50, Math.round(combatant?.initiativeBonus ?? 0)));
  $('initiative-bonus-field').hidden = state.rules.initiative !== 'd20';
  $('character-sheet').open = !state.rules.dnd;
  $('character-sheet').hidden = !state.rules.fieldList.length;
  $('system-speed-label').firstChild.textContent = 'Запас движения · ' + state.rules.unit;
  form.elements.speed.placeholder = String(state.rules.speed);
  form.elements.speed.value = combatant?.speed != null ? RulesProfile.amount(combatant.speed, state.rules) : '';
  const values = RulesProfile.actorSheet(combatant, state.rules);
  $('character-system-fields').replaceChildren(...state.rules.fieldList.map(field => {
    const label = document.createElement('label'), heading = document.createElement('span'), input = document.createElement('input');
    heading.textContent = field.name;
    heading.dataset.pixelIcon = field.icon;
    input.name = 'sheet-' + field.id;
    input.type = field.type === 'check' ? 'checkbox' : field.type === 'text' ? 'text' : 'number';
    if (input.type === 'checkbox') {
      label.className = 'checkbox-label';
      input.checked = values[field.id];
    } else {
      input.value = values[field.id];
      input.min = field.min; input.max = field.max; input.maxLength = 600;
    }
    label.append(heading, input);
    return label;
  }));
  form.elements.movementSound.value = SoundLibrary.moveSound(combatant?.movementSound);
  $('sound-preview-step').disabled = form.elements.movementSound.value === 'none';
  $('editor-title').textContent = template ? (combatant ? 'Редактировать заготовку' : 'Новая заготовка')
    : (combatant ? 'Редактировать участника' : 'Добавить участника');
  if (imported) $('editor-title').textContent = template ? 'Импорт в заготовки' : 'Импорт в трекер';
  $('import-portrait-hint').hidden = !imported;
  $('import-portrait-hint').textContent = imported
    ? `Проверь портрет. Можно оставить картинку из JSON, выбрать файл или вставить изображение из буфера.${imported.initiativeNeedsReview ? ' Проверь бонус инициативы из листа.' : ''}`
    : '';
  $('editor-submit').textContent = template || editingCombatant ? 'Сохранить' : 'Добавить в трекер';
  $('save-template-copy').hidden = !editingCombatant;
  const showHp = !!editingCombatant || !!imported && !template;
  $('current-hp-field').hidden = !showHp;
  form.elements.hp.disabled = !showHp;
  form.elements.hp.required = showHp;
  if (combatant) {
    form.elements.name.value = combatant.name;
    form.elements.maxHp.value = Math.max(1, Math.min(999999, Math.round(combatant.maxHp)));
    if (showHp) form.elements.hp.value = Math.max(0, Math.min(Number(form.elements.maxHp.value), Math.round(combatant.hp)));
  }
  openDialog('editor');
}
$('add-combatant').onclick = () => openCombatantEditor();
$('save-template-copy').onclick = () => {
  if ($('combatant-form').reportValidity()) saveCombatant(true);
};
$('combatant-form').onsubmit = async e => {
  e.preventDefault();
  await saveCombatant(false);
};
async function saveCombatant(copyTemplate) {
  if (portraitDraft.busy) return;
  const form = $('combatant-form'), f = new FormData(form);
  const payload = {
    name: f.get('name'), maxHp: Number(f.get('maxHp')),
    initiativeBonus: Number(form.elements.initiativeBonus.value),
    role: f.get('role'), image: portraitDraft.assets[0] ?? null, movementSound: f.get('movementSound'),
    tokenSize: Number(f.get('tokenSize')), tokenFrame: f.get('tokenFrame'), visionFeet: Number(f.get('visionFeet')),
    speed: f.get('speed') === '' ? null : RulesProfile.fromDisplay(f.get('speed'), state.rules),
    sheet: Object.fromEntries(state.rules.fieldList.map(field => [field.id,
      field.type === 'check' ? f.has('sheet-' + field.id) : f.get('sheet-' + field.id)]))
  };
  if (state.rules.resource) {
    payload.maxResource = Number(f.get('maxResource'));
    payload.resource = f.get('resource') === '' ? payload.maxResource : Number(f.get('resource'));
  }
  const template = editingTemplate !== null || copyTemplate;
  if (template && editingTemplate) payload.id = editingTemplate;
  if (!template && editingCombatant) Object.assign(payload, { id: editingCombatant, hp: Number(f.get('hp')) });
  if (!template && importedCharacter) payload.hp = Number(f.get('hp'));
  const r = await dispatch(template ? 'library:save' : editingCombatant ? 'combatant:edit' : 'combatant:add', payload, editingContext);
  if (r?.ok) {
    closeDialog($('editor'));
    if (template && importedCharacter) $('open-library').click();
  }
  if (r?.ok && copyTemplate) toast('Персонаж сохранён в заготовках');
}
combatHpForm.onsubmit = async event => {
  event.preventDefault();
  const expression = combatHpInput.value.trim().replace('−', '-');
  if (!expression) { combatHpInput.focus(); return; }
  const id = combatHpForm.dataset.id, context = currentContext();
  combatHpInput.value = '';
  hpDrafts.delete(id);
  const response = await dispatch('combatant:hp', { id, expression }, context);
  if (context.expectedBattleId !== state.activeBattleId || context.expectedCampaignId !== campaignId || hpDrafts.has(id)) return;
  const sameMenu = $('combat-hp-popover').matches(':popover-open') && combatHpForm.dataset.id === id;
  if (response?.ok) {
    if (sameMenu) combatTracker?.close(true);
  } else {
    hpDrafts.set(id, expression);
    if (sameMenu) { combatHpInput.value = expression; combatHpInput.focus(); }
  }
};
combatHpInput.oninput = () => hpDrafts.set(combatHpForm.dataset.id, combatHpInput.value);
$('combat-hp-popover').addEventListener('click', event => {
  const expression = event.target.closest('[data-card-hp]')?.dataset.cardHp;
  if (expression) dispatch('combatant:hp', { id: combatHpForm.dataset.id, expression });
});
function clearCombatFilter() {
  $('combat-search').value = $('combat-role-filter').value = '';
  renderCombat();
}
function setCombatFilter(open) {
  $('combat-search-row').hidden = !open;
  $('toggle-combat-filter').setAttribute('aria-expanded', String(open));
  if (open) $('combat-search').focus({ preventScroll: true });
  else clearCombatFilter();
}
$('toggle-combat-filter').onclick = () => setCombatFilter($('combat-search-row').hidden);
$('clear-combat-filter').onclick = () => { clearCombatFilter(); $('combat-search').focus(); };
$('combat-search-row').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || document.querySelector('#tutorial-guide:popover-open')) return;
  event.preventDefault();
  event.stopPropagation();
  setCombatFilter(false);
  $('toggle-combat-filter').focus();
});
$('combat-search').oninput = renderCombat;
$('combat-role-filter').onchange = renderCombat;
async function focusCombatant(id) {
  if (!id) return;
  if (expanded && expanded !== 'combat') await expandPanel(expanded);
  const selector = `.combat-card[data-id="${CSS.escape(id)}"] .initiative-value`;
  if (!$('combat-list').querySelector(selector)) clearCombatFilter();
  $('combat-list').querySelector(selector)?.focus();
}
$('turn-actor').onclick = () => focusCombatant(state.turn);
$('current-turn').addEventListener('click', event => {
  const expression = event.target.closest('[data-quick-hp]')?.dataset.quickHp;
  if (expression && state.turn) dispatch('combatant:hp', { id: state.turn, expression });
});
$('next-turn').onclick = () => dispatch('combat:next');
let endCombatContext;
const endCombatDialog = $('end-combat-dialog');
$('end-combat').onclick = () => {
  endCombatContext = currentContext();
  openDialog(endCombatDialog.id);
  endCombatDialog.querySelector('[data-close-dialog]').focus();
};
$('end-combat-form').onsubmit = async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if ((await dispatch('combat:end', {}, endCombatContext))?.ok && endCombatDialog.open) {
      closeDialog(endCombatDialog);
      $('next-turn').focus({ preventScroll: true });
    }
  } finally { button.disabled = false; }
};
$('reset-order').onclick = () => dispatch('combat:sort');
function renderInitiative() {
  for (const button of document.querySelectorAll('[data-roll-role]')) {
    button.disabled = !state.combatants.some(c => c.role === button.dataset.rollRole);
  }
  const hasProgress = state.round !== 1 || state.turn || state.manualOrder || state.combatants.some(c => c.initiative != null);
  $('reset-initiative').disabled = !hasProgress;
  if (!hasProgress) $('initiative-reset-confirm').hidden = true;
  $('initiative-results').innerHTML = state.combatants
    .filter(c => c.initiativeRoll)
    .sort((a, b) => b.initiative - a.initiative)
    .map(c => `<div><strong>${escapeHTML(c.name)}</strong><span>${escapeHTML(rollText(c))}</span></div>`).join('');
}
$('roll-initiative').onclick = () => {
  initiativeContext = currentContext();
  $('initiative-reset-confirm').hidden = true;
  renderInitiative();
  openDialog('initiative-dialog');
};
$('reset-initiative').onclick = () => {
  $('initiative-reset-confirm').hidden = false;
  $('cancel-initiative-reset').focus();
};
$('cancel-initiative-reset').onclick = () => {
  $('initiative-reset-confirm').hidden = true;
  $('reset-initiative').focus();
};
$('confirm-initiative-reset').onclick = async () => {
  if ((await dispatch('combat:reset-initiative', {}, initiativeContext))?.ok) {
    closeDialog($('initiative-dialog'));
    toast('Инициатива сброшена. Начинается первый раунд.');
  }
};
function openConditions(id) {
  const actor = state.combatants.find(c => c.id === id);
  if (!actor) return;
  conditionEdit = { id, context: currentContext() };
  $('condition-actor').textContent = actor.name;
  $('auto-unconscious').hidden = !state.rules.dnd || actor.hp !== 0;
  $('exhaustion-fields').hidden = !state.rules.dnd;
  $('exhaustion-level').value = actor.exhaustion ?? 0;
  $('exhaustion-duration').value = actor.durations?.exhaustion ?? '';
  $('exhaustion-duration').disabled = !actor.exhaustion;
  const selected = new Set(actor.conditions ?? []);
  const choices = state.rules.dnd ? conditionDefinitions.filter(effect => effect.id !== 'exhaustion') : state.rules.conditions;
  $('condition-list').innerHTML = choices.map(effect =>
    `<div class="condition-duration"><label class="checkbox-label"><input type="checkbox" name="condition" value="${escapeHTML(effect.id)}" ${selected.has(effect.id) ? 'checked' : ''}> ${escapeHTML(effect.name)}</label><input type="number" name="duration-${escapeHTML(effect.id)}" data-duration min="1" max="99" placeholder="—" aria-label="Раундов для состояния ${escapeHTML(effect.name)}" value="${Number(actor.durations?.[effect.id]) || ''}" ${selected.has(effect.id) ? '' : 'disabled'}></div>`
  ).join('') || '<p class="dialog-hint">Добавь состояния в настройках правил кампании.</p>';
  openDialog('condition-dialog');
}
$('condition-list').onchange = event => {
  if (event.target.name === 'condition') event.target.closest('.condition-duration').querySelector('[data-duration]').disabled = !event.target.checked;
};
$('exhaustion-level').onchange = event => { $('exhaustion-duration').disabled = event.target.value === '0'; };
$('condition-form').onsubmit = async event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const conditions = data.getAll('condition'), exhaustion = Number($('exhaustion-level').value);
  const durations = Object.fromEntries(conditions.map(id => [id, Number(data.get('duration-' + id))]));
  if (exhaustion) durations.exhaustion = Number(data.get('exhaustion-duration'));
  const response = await dispatch('combatant:conditions', {
    id: conditionEdit.id, conditions, exhaustion, durations
  }, conditionEdit.context);
  if (response?.ok) closeDialog($('condition-dialog'));
};
let tokenMenu;
const tokenSettings = $('token-map-settings');
const tokenNameFields = tokenSettings.elements;
const actorVision = $('combatant-form').elements.visionFeet;
actorVision.oninput = () => { $('actor-vision-label').value = mapDistance(actorVision.value); };
function showTokenVision() {
  $('token-vision-label').value = mapDistance(tokenSettings.elements.visionFeet.value);
}
tokenSettings.elements.visionFeet.oninput = () => { tokenMenu.visionEdited = true; tokenMenu.resetVision = false; showTokenVision(); };
$('token-default-vision').onclick = () => {
  tokenMenu.visionEdited = true;
  tokenMenu.resetVision = true;
  tokenSettings.elements.visionFeet.value = tokenMenu.actorVision;
  showTokenVision();
};
for (const [button, step] of [['token-lower', -5], ['token-raise', 5]]) {
  $(button).onclick = () => {
    const field = tokenSettings.elements.elevation;
    field.value = RulesProfile.amount(TokenStyle.elevation(RulesProfile.fromDisplay(field.valueAsNumber, state.rules) + step), state.rules);
  };
}
function selectedTokenInk() {
  const { nameColorMode, nameColorFrom, nameColorTo } = tokenNameFields;
  switch (nameColorMode.value) {
    case 'custom': return nameColorFrom.value;
    case 'gradient': return { from: nameColorFrom.value, to: nameColorTo.value };
    case 'rainbow': return 'rainbow';
    default: return null;
  }
}
function refreshTokenNamePreview() {
  const { nameText, nameSize, nameColorMode } = tokenNameFields;
  const custom = nameColorMode.value === 'custom', gradient = nameColorMode.value === 'gradient';
  $('token-name-first-color').hidden = !custom && !gradient;
  $('token-name-first-label').textContent = gradient ? 'Начальный цвет' : 'Цвет текста';
  $('token-name-last-color').hidden = !gradient;
  const preview = $('token-name-preview');
  const look = tokenNameAppearance(selectedTokenInk(), Number.isFinite(nameSize.valueAsNumber) ? nameSize.valueAsNumber : state.map.tokenNameSize ?? 12);
  preview.firstElementChild.textContent = nameText.value.trim() || nameText.placeholder;
  preview.dataset.namePaint = look.paint;
  preview.dataset.nameBackground = look.background;
  preview.style.cssText = look.style;
}
for (const name of ['nameText', 'nameSize', 'nameColorFrom', 'nameColorTo']) tokenNameFields[name].oninput = refreshTokenNamePreview;
tokenNameFields.nameColorMode.onchange = refreshTokenNamePreview;
tokenSettings.onsubmit = async event => {
  event.preventDefault();
  const { id, context, visionEdited, resetVision } = tokenMenu;
  const { elevation, nameDisplay, nameSize, nameText } = tokenNameFields;
  const fields = {
    id, elevation: RulesProfile.fromDisplay(elevation.valueAsNumber, state.rules),
    nameDisplay: nameDisplay.value || null, nameSize: Number.isFinite(nameSize.valueAsNumber) ? nameSize.valueAsNumber : null,
    nameText: nameText.value.trim() || null, nameColor: selectedTokenInk(),
  };
  if (visionEdited) fields.visionFeet = resetVision ? null : tokenSettings.elements.visionFeet.valueAsNumber;
  if ((await dispatch('token:settings', fields, context))?.ok && $('token-actions-dialog').open) closeDialog($('token-actions-dialog'));
};
function openTokenMenu(id) {
  const entry = state.tokens.find(item => item.combatantId === id);
  if (!entry) return;
  if (!document.documentElement.hasAttribute('data-tutorial-opening')) pickToken(entry.combatantId);
  const actor = mapActors().get(entry.combatantId);
  const defaultVision = TokenStyle.vision(actor?.visionFeet);
  tokenMenu = { id: entry.combatantId, hidden: Boolean(entry.hidden), context: currentContext(), actorVision: defaultVision };
  const elevation = tokenSettings.elements.elevation;
  elevation.step = state.rules.unit === 'фут.' ? '1' : 'any';
  elevation.max = RulesProfile.amount(9999, state.rules);
  elevation.min = -Number(elevation.max);
  $('token-height-label').textContent = 'Высота · ' + state.rules.unit;
  elevation.value = RulesProfile.amount(TokenStyle.elevation(entry.elevation), state.rules);
  tokenSettings.elements.visionFeet.value = TokenStyle.vision(entry.visionFeet ?? defaultVision);
  const { nameDisplay, nameSize, nameText, nameColorMode, nameColorFrom, nameColorTo } = tokenNameFields;
  nameDisplay.value = nameDisplayModes.includes(entry.nameDisplay) ? entry.nameDisplay : '';
  nameSize.value = entry.nameSize ?? '';
  nameText.value = entry.nameText ?? '';
  nameText.placeholder = actor?.name ?? 'Имя персонажа';
  const ink = entry.nameColor, solid = tokenNameHex(ink), start = tokenNameHex(ink?.from), end = tokenNameHex(ink?.to);
  nameColorMode.value = ink === 'rainbow' ? 'rainbow' : start && end ? 'gradient' : solid ? 'custom' : 'default';
  nameColorFrom.value = solid || start || '#f0be89';
  nameColorTo.value = end || '#8edfff';
  showTokenVision();
  refreshTokenNamePreview();
  $('token-actions-title').textContent = actor?.name ?? 'Токен';
  $('token-toggle-visibility').textContent = entry.hidden ? 'Показать игрокам' : 'Скрыть от игроков';
  openDialog('token-actions-dialog');
}
$('map-tokens').addEventListener('contextmenu', event => {
  const token = event.target.closest('[data-token]');
  if (isPlayerMap || !token) return;
  event.preventDefault();
  if (!document.documentElement.hasAttribute('data-tutorial-opening') && selectedTokens.size > 1 &&
      selectedTokens.has(token.dataset.token)) openTokenGroup('settings');
  else openTokenMenu(token.dataset.token);
});
$('token-toggle-visibility').onclick = async () => {
  const { id, hidden, context } = tokenMenu;
  if ((await dispatch('token:visibility', { id, hidden: !hidden }, context))?.ok && $('token-actions-dialog').open) {
    closeDialog($('token-actions-dialog'));
  }
};
$('token-open-conditions').onclick = () => {
  closeDialog($('token-actions-dialog'));
  openConditions(tokenMenu.id);
};
$('token-remove-map').onclick = () => {
  closeDialog($('token-actions-dialog'));
  askRemoveToken(tokenMenu.id);
};
$('undo-hp').onclick = () => dispatch('combatant:undo');
$('import-map').onclick = () => loadMap(api.importFile('image'));
$('paste-map').onclick = () => loadMap(api.pasteImage());
$('map-image').onload = () => { if (state) renderMap(); };
$('map-settings').onclick = () => {
  mapTools?.close();
  gridContext = currentContext();
  const form = $('grid-form');
  for (const key of ['grid', 'offsetX', 'offsetY', 'opacity', 'color']) form.elements[key].value = state.map[key];
  form.elements.diagonals.value = state.map.diagonals ?? 'equal';
  form.elements.gridType.value = state.map.gridType ?? 'square';
  form.elements.gridEven.checked = state.map.gridEven === true;
  form.elements.visible.checked = state.map.visible;
  form.elements.playerGrid.checked = state.map.playerGrid ?? state.map.visible;
  form.elements.tokenNames.value = state.map.tokenNames ?? 'always';
  form.elements.tokenNameSize.value = state.map.tokenNameSize ?? 12;
  renderGridPreview();
  openDialog('grid-dialog');
};
function readGridSettings(form) {
  const { grid, offsetX, offsetY, opacity, color, visible, playerGrid, diagonals, gridType, gridEven, tokenNames, tokenNameSize } = form.elements;
  return { grid: Number(grid.value), offsetX: Number(offsetX.value), offsetY: Number(offsetY.value),
    opacity: Number(opacity.value), color: color.value, visible: visible.checked, diagonals: diagonals.value,
    gridType: gridType.value, gridEven: gridEven.checked, playerGrid: playerGrid.checked,
    tokenNames: tokenNames.value, tokenNameSize: tokenNameSize.valueAsNumber };
}
const gridForm = $('grid-form');
gridForm.elements.gridType.replaceChildren(...Object.entries(MapGeometry.gridTypes).map(([id, title]) => new Option(title, id)));
function renderGridPreview() {
  const map = readGridSettings(gridForm);
  $('grid-dialog').querySelector('h2').dataset.pixelIcon = MapGeometry.isHex(map) ? 'hex' : 'grid';
  $('grid-even-field').hidden = !MapGeometry.isHex(map);
  $('grid-diagonal-field').hidden = map.gridType !== 'square';
  if (map.grid > 0) {
    const preview = $('grid-preview'), scale = Math.min(1, 40 / map.grid);
    const image = preview.querySelector('img');
    const src = state?.map.image ? assetURL(state.map.image, true) : state?.map.demo === false ? null : 'assets/demo-map.svg';
    image.hidden = !src;
    if (src && image.getAttribute('src') !== src) image.src = src;
    const dimensions = mapImageSize();
    image.style.width = dimensions.width * scale + 'px';
    image.style.height = dimensions.height * scale + 'px';
    MapGeometry.applyGrid(preview, map, scale);
    const sample = MapGeometry.cellCenter(map, 1, 1);
    preview.querySelector('.grid-sample-token').style.transform = `translate(${Math.max(18, Math.min(155, sample.x * scale))}px,${Math.max(18, Math.min(65, sample.y * scale))}px)`;
  }
}
gridForm.oninput = renderGridPreview;
$('grid-form').onsubmit = async e => {
  e.preventDefault();
  const response = await dispatch('map:settings', readGridSettings(e.target), gridContext);
  if (response?.ok) closeDialog($('grid-dialog'));
};
const viewport = $('map-viewport');
let templateMenu;
const mapTemplates = createMapTemplates({
  readOnly: isPlayerMap, formatDistance: mapDistance,
  openMenu(template) {
    if (!template) return;
    templateMenu = { id: template.id, context: currentContext() };
    $('map-template-title').textContent = `${measurementNames[template.kind]} · ${mapDistance(template.feet)}`;
    const fields = $('map-template-form').elements;
    fields.kind.value = template.kind;
    fields.distance.value = RulesProfile.amount(template.feet, state.rules);
    fields.distance.max = RulesProfile.amount(500, state.rules);
    fields.x.value = template.x;
    fields.y.value = template.y;
    fields.angle.value = template.angle * 180 / Math.PI;
    fields.color.value = template.color ?? '#80cbe3';
    $('template-distance-label').textContent = 'Размер · ' + state.rules.unit;
    openDialog('map-template-dialog');
  },
});
$('map-template-form').onsubmit = async event => {
  event.preventDefault();
  const { id, context } = templateMenu;
  const fields = event.currentTarget.elements;
  const payload = { id, kind: fields.kind.value, x: fields.x.valueAsNumber, y: fields.y.valueAsNumber,
    angle: fields.angle.valueAsNumber * Math.PI / 180, color: fields.color.value,
    feet: RulesProfile.fromDisplay(fields.distance.valueAsNumber, state.rules) };
  if ((await dispatch('template:edit', payload, context))?.ok && $('map-template-dialog').open) closeDialog($('map-template-dialog'));
};
$('map-template-remove').onclick = async () => {
  const { id, context } = templateMenu;
  if ((await dispatch('template:remove', { id }, context))?.ok && $('map-template-dialog').open) {
    closeDialog($('map-template-dialog'));
  }
};
const mapTools = !detachedPanel ? createMapTools({
  viewport, getState: () => state, getLayout: () => boardLayout, pointAt: mapPointAt,
  dispatch, context: currentContext, formatDistance: mapDistance,
}) : null;
if (mapTools) {
  const activateMapTool = (tool, settings) => {
    if (cancelEventCells) cancelEventCells();
    cancelTokenDrag?.();
    setPlacement(null);
    mapScene.hideEditor();
    mapWorkbench?.closeZone();
    mapTools.select(tool, settings);
  };
  mapTools.group.onclick = event => {
    const button = event.target.closest('[data-map-tool]');
    if (button && state) activateMapTool(button.dataset.mapTool);
  };
  const adjustGrid = $('adjust-grid-with-mouse');
  adjustGrid.hidden = false;
  adjustGrid.onclick = () => {
    const form = $('grid-form');
    if (!form.reportValidity()) return;
    const settings = readGridSettings(form);
    closeDialog($('grid-dialog'));
    activateMapTool('grid', settings);
  };
  const reveal = document.createElement('button');
  reveal.type = 'button';
  reveal.id = 'reveal-hidden-enemies';
  reveal.dataset.pixelIcon = 'eye';
  reveal.hidden = true;
  reveal.onclick = () => {
    const ids = hiddenEnemies();
    if (ids.length) dispatch('token:visibility', { ids, hidden: false });
  };
  mapTools.bar.querySelector('.map-measure-group').after(reveal);
  $('edit-terrain').addEventListener('click', () => mapTools.close(), { capture: true });
}
const mapWorkbench = mapTools ? createMapWorkbench({ viewport, refreshLabels: queuePlayerLabels, measurements: mapTools,
  getState: () => state, getLayout: () => boardLayout, pointAt: mapPointAt, context: currentContext,
  dispatch, openDialog, closeDialog, closeTools() {
    mapTools.close();
    mapScene.hideEditor();
    if (cancelEventCells) cancelEventCells();
    cancelTokenDrag?.();
    setPlacement(null);
  }
}) : null;
$('edit-terrain').addEventListener('click', () => {
  mapWorkbench?.closeZone();
  mapWorkbench?.setMarksHidden(false);
}, { capture: true });
function hiddenEnemies() {
  const actors = mapActors();
  return state.tokens.filter(token => token.hidden && actors.get(token.combatantId)?.role === 'enemy').map(token => token.combatantId);
}
const mapScene = createMapTerrain({
  getState: () => state,
  getLayout: () => boardLayout,
  getPoint(event) {
    const point = mapPointAt(event.clientX, event.clientY);
    return { x: point.x / boardLayout.zoom, y: point.y / boardLayout.zoom };
  },
  dispatch, redraw: renderMap,
  expand: () => expandPanel('map'), isExpanded: () => expanded === 'map', readOnly: isPlayerMap,
  editItem: openMapItemEditor, editPortal: portal => portalTools?.edit(portal), assetURL, toast,
  openDialog, closeDialog, context: currentContext,
});
const portalTools = isPlayerMap || detachedPanel ? null : createPortalTools({
  getState: () => state, context: currentContext, selectedToken: () => selectedToken,
  dispatch, openDialog, closeDialog, toast, preview: data => result(api.portalMapPreview(data)), assetURL,
  place(entry) {
    mapScene.hideEditor();
    setPlacement(entry);
    viewport.focus({ preventScroll: true });
  },
});

function renderItemIcon() {
  const preview = $('item-icon-preview');
  preview.replaceChildren();
  if (mapItemDraft.image) {
    const image = document.createElement('img');
    image.src = assetURL(mapItemDraft.image);
    image.alt = '';
    preview.append(image);
  } else preview.textContent = '◆';
  $('clear-item-icon').hidden = !mapItemDraft.image;
}
function openMapItemEditor(item) {
  mapItemDraft = { id: item?.id, image: item?.image ?? null, context: currentContext() };
  $('item-name').value = item?.name ?? '';
  $('submit-map-item').textContent = item ? 'Сохранить' : 'Разместить на карте';
  renderItemIcon();
  openDialog('map-item-dialog');
}
async function loadItemIcon(promise) {
  const draft = mapItemDraft;
  const chosen = await result(promise);
  if (chosen?.asset && mapItemDraft === draft && $('map-item-dialog').open) {
    draft.image = chosen.asset;
    renderItemIcon();
  }
}
$('choose-item-icon').onclick = () => loadItemIcon(api.importFile('image'));
$('map-item-dialog').addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
$('map-item-dialog').addEventListener('drop', event => {
  const file = event.dataTransfer.files[0];
  if (!file) return;
  event.preventDefault();
  loadItemIcon(api.importDrop(file, 'image'));
});
$('clear-item-icon').onclick = () => { mapItemDraft.image = null; renderItemIcon(); };
async function beginItemPlacement(item, context) {
  if (expanded && expanded !== 'map') await expandPanel('map');
  mapScene.hideEditor();
  setPlacement({ kind: 'item', name: item.name, image: item.image, context });
  viewport.focus({ preventScroll: true });
}
$('map-item-form').onsubmit = async event => {
  event.preventDefault();
  const name = $('item-name').value.trim();
  if (!name) return;
  const { id, image, context } = mapItemDraft;
  closeDialog($('map-item-dialog'));
  if (id) await dispatch('terrain:edit-item', { id, name, image }, context);
  else {
    if (context.expectedMapId !== state.activeMapId) return toast('Карта переключилась. Создай предмет заново.');
    await beginItemPlacement({ name, image }, context);
  }
};

function pickToken(id, showTools = true) {
  selectTokens(id ? [id] : [], id, showTools);
}
function selectTokens(ids, anchor = ids[0] ?? null, showTools = true) {
  selectedTokens = new Set(ids);
  selectedToken = anchor;
  tokenToolsOpen = Boolean(anchor && showTools);
  for (const token of $('map-tokens').children) token.classList.toggle('selected-token', selectedTokens.has(token.dataset.token));
  positionTokenTools();
}
function selectedMapToken() {
  return selectedToken && $('map-tokens').querySelector('[data-token="' + CSS.escape(selectedToken) + '"]');
}
function toggleTokenTools(target) {
  if (isPlayerMap || draggingToken || placement || mapScene.isEditing() || mapTools?.active() ||
      cancelEventCells || viewport.classList.contains('editing-map-zones')) return false;
  const token = target ?? selectedMapToken();
  if (!token) return false;
  const id = token.dataset.token;
  const inGroup = selectedTokens.has(id);
  const show = !inGroup || !tokenToolsOpen || $('token-tools-inline').hidden;
  selectTokens(inGroup ? selectedTokens : [id], id, show);
  token.focus({ preventScroll: true });
  return true;
}
function positionTokenTools() {
  const tools = $('token-tools-inline');
  const token = tokenToolsOpen && !isPlayerMap && !draggingToken && !placement && !mapScene.isEditing() && selectedMapToken();
  if (!token || !viewport.getClientRects().length) { tools.hidden = true; return; }
  const view = viewport.getBoundingClientRect(), box = token.getBoundingClientRect();
  if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) { tools.hidden = true; return; }
  tools.hidden = false;
  const group = selectedTokens.size > 1, active = state.combatants.some(actor => actor.id === selectedToken);
  const count = $('selected-token-count');
  count.hidden = !group;
  count.value = String(selectedTokens.size);
  const health = tools.querySelector('[data-token-quick="health"]');
  health.hidden = group;
  health.disabled = !active;
  tools.querySelector('[data-token-quick="conditions"]').disabled = !group && !active;
  const hidden = state.tokens.filter(token => selectedTokens.has(token.combatantId) && token.hidden).length;
  const reveal = tools.querySelector('[data-token-quick="reveal"]');
  reveal.hidden = !group || !hidden;
  const visibility = tools.querySelector('[data-token-quick="visibility"]');
  visibility.hidden = group && hidden === selectedTokens.size;
  visibility.title = group ? 'Скрыть выбранных от игроков' : hidden ? 'Показать игрокам' : 'Скрыть от игроков';
  visibility.setAttribute('aria-label', visibility.title);
  const width = tools.offsetWidth, height = tools.offsetHeight;
  const left = Math.max(view.left + 3, Math.min(view.right - width - 3, box.left + (box.width - width) / 2));
  const label = token.querySelector('.token-overhead').getBoundingClientRect();
  const above = (label.height ? Math.min(box.top, label.top) : box.top) - height - 4;
  const top = above >= view.top ? above : Math.min(view.bottom - height, box.bottom);
  tools.style.left = left + 'px';
  tools.style.top = top + 'px';
}
$('token-tools-inline').onclick = event => {
  const action = event.target.closest('button')?.dataset.tokenQuick;
  if (event.target.closest('button')?.disabled) return;
  const actor = state.combatants.find(actor => actor.id === selectedToken);
  const token = state.tokens.find(token => token.combatantId === selectedToken);
  if (!token) return;
  if (selectedTokens.size > 1) {
    if (action === 'settings' || action === 'conditions') openTokenGroup(action);
    else if (action === 'visibility' || action === 'reveal') dispatch('token:visibility', { ids: [...selectedTokens], hidden: action === 'visibility' });
    return;
  }
  if (action === 'health' && actor) openCombatantEditor(actor);
  if (action === 'conditions' && actor) openConditions(actor.id);
  if (action === 'settings') openTokenMenu(token.combatantId);
  if (action === 'visibility') dispatch('token:visibility', { id: token.combatantId, hidden: !token.hidden });
};
function tokenSelectionReady() {
  return Boolean(boardProjection && !draggingToken && !placement && !mapScene.isEditing() && !mapTools?.active() &&
    !cancelEventCells && !viewport.classList.contains('editing-map-zones') && !document.querySelector('dialog[open]'));
}
const tokenSelection = mapWorkbench ? (() => {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'select-token-group';
  button.textContent = 'Выделить';
  button.title = 'Выделить жетоны рамкой · Alt + перетаскивание';
  button.dataset.pixelIcon = 'cursor';
  button.setAttribute('aria-pressed', 'false');
  $('map-workbench').before(button);
  return createTokenSelection({ viewport, button, box: $('token-selection-box'), canStart: tokenSelectionReady,
    select: ids => selectTokens(ids) });
})() : null;
const groupForm = $('token-group-form');
let groupEdit;
function openTokenGroup(action) {
  groupEdit = { action, ids: [...selectedTokens], context: currentContext() };
  groupForm.reset();
  const effects = action === 'conditions', fields = groupForm.elements;
  $('token-group-title').textContent = (effects ? 'Состояния' : 'Высота') + ' · ' + groupEdit.ids.length;
  $('token-group-height').hidden = effects;
  $('token-group-effects').hidden = !effects;
  $('group-height-label').textContent = state.rules.unit;
  fields.elevation.disabled = effects;
  fields.elevation.required = !effects;
  fields.elevation.value = RulesProfile.amount(5, state.rules);
  fields.effect.replaceChildren(...(state.rules.dnd ? conditionDefinitions.filter(effect => effect.id !== 'exhaustion') : state.rules.conditions)
    .map(effect => new Option(effect.name, effect.id)));
  fields.effect.required = effects;
  fields.effect.disabled = !effects;
  fields.rounds.disabled = !effects;
  openDialog('token-group-dialog');
}
groupForm.elements.effectMode.onchange = event => { groupForm.elements.rounds.disabled = event.target.value === 'remove'; };
groupForm.onsubmit = async event => {
  event.preventDefault();
  const { action, ids, context } = groupEdit;
  const fields = groupForm.elements;
  const response = action === 'conditions'
    ? await dispatch('token:effect', { ids, effect: fields.effect.value, mode: fields.effectMode.value, rounds: fields.rounds.valueAsNumber }, context)
    : await dispatch('token:settings', { ids, elevation: RulesProfile.fromDisplay(fields.elevation.valueAsNumber, state.rules), heightMode: fields.heightMode.value }, context);
  if (response?.ok && $('token-group-dialog').open) closeDialog($('token-group-dialog'));
};
const tutorial = detachedPanel ? null : createTutorial({
  openDialog, closeDialog, refreshRemote: syncRemoteBounds, showNotes: () => selectCharacters('notes'),
  useWorkspace: async () => {
    const panel = expanded;
    if (!panel) return;
    await expandPanel(panel, { animate: false });
    return () => { if (!expanded) return expandPanel(panel, { animate: false }); };
  },
  setTablesOpen: open => {
    if (referenceTablesOpen === open) return;
    referenceTablesOpen = open;
    renderReference();
  },
});
viewport.closest('.map-view').addEventListener('auxclick', event => {
  if ((event.button !== 3 && event.button !== 4) || event.pointerType === 'touch' ||
      document.querySelector('dialog[open]')) return;
  if (toggleTokenTools(event.target.closest('[data-token]'))) event.preventDefault();
});
function setPlacement(value) {
  if (value?.kind === 'note' || value?.kind === 'portal') mapWorkbench?.setMarksHidden(false);
  if (value) { mapTools?.close(); tokenSelection?.close(); }
  placement = value;
  const hint = $('placement-hint');
  hint.hidden = !placement;
  hint.textContent = placement ? `${placement.name} · выбери клетку · Esc отменяет` : '';
  viewport.classList.toggle('placing-token', !!placement);
  positionTokenTools();
}
async function beginPlacement(kind, id, context = currentContext()) {
  if (detachedPanel) return result(api.placeToken({ kind, id, ...context }));
  if (context.expectedMapId !== state.activeMapId || context.expectedBattleId !== state.activeBattleId) return;
  const item = (kind === 'template' ? state.library : state.combatants).find(actor => actor.id === id);
  if (!item) return;
  if (expanded && expanded !== 'map') await expandPanel('map');
  mapScene.hideEditor();
  pickToken(null);
  setPlacement({ kind, id, context, name: item.name });
  viewport.focus({ preventScroll: true });
}
function placementCell(event) {
  if (!boardProjection) return null;
  const { map } = state;
  const point = mapPointAt(event.clientX, event.clientY), zoom = boardLayout.zoom;
  if (point.x < 0 || point.y < 0 || point.x >= boardLayout.width || point.y >= boardLayout.height) return null;
  return MapGeometry.cellAt(map, point.x / zoom, point.y / zoom);
}
async function pickEventCells(initial, done) {
  mapTools?.close();
  setPlacement(null);
  mapScene.hideEditor();
  if (expanded && expanded !== 'map') await expandPanel(expanded);
  const bar = $('event-cell-picker'), counter = $('event-cell-count'), picked = [...initial];
  const marks = document.createElement('div');
  marks.className = 'event-cell-marks';
  marks.setAttribute('aria-hidden', 'true');
  $('map-world').append(marks);
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const update = () => {
    counter.textContent = picked.length ? 'Выбрано клеток: ' + picked.length : 'Выбери до 12 клеток на карте';
    marks.replaceChildren(...picked.map(({ col, row }) => {
      const mark = document.createElement('i');
      mark.style.setProperty('--col', col);
      mark.style.setProperty('--row', row);
      return mark;
    }));
  };
  const finish = save => {
    controller.abort();
    marks.remove();
    bar.hidden = true;
    viewport.classList.remove('event-cell-picking');
    cancelEventCells = null;
    done(save ? picked : null);
  };
  function choose(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const cell = placementCell(event);
    if (!cell) return;
    const index = picked.findIndex(other => other.col === cell.col && other.row === cell.row);
    if (index >= 0) picked.splice(index, 1);
    else if (picked.length < 12) picked.push(cell);
    update();
  }
  bar.hidden = false;
  viewport.classList.add('event-cell-picking');
  cancelEventCells = () => finish(false);
  viewport.addEventListener('pointerdown', choose, options);
  viewport.addEventListener('click', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  }, options);
  $('event-cell-done').addEventListener('click', () => finish(true), options);
  $('event-cell-cancel').addEventListener('click', cancelEventCells, options);
  viewport.focus({ preventScroll: true });
  update();
}
async function putItem(item, cell, map, context) {
  const a = MapGeometry.cellCenter(map, cell.col, cell.row);
  return dispatch('terrain:add', { kind: 'item', name: item.name, image: item.image, a }, context);
}
let pinsKey = [], pendingPinRemoval;
const removeMapPinDialog = $('remove-map-pin-dialog');
$('remove-map-pin-form').onsubmit = async event => {
  event.preventDefault();
  const removal = pendingPinRemoval;
  const button = event.currentTarget.querySelector('button[type="submit"]');
  if (!removal || button.disabled) return;
  button.disabled = true;
  try {
    const response = await dispatch('map:unpin', { id: removal.id }, removal.context);
    if (response?.ok && removeMapPinDialog.open && pendingPinRemoval === removal) {
      closeDialog(removeMapPinDialog);
      $('map-viewport').focus({ preventScroll: true });
    }
  } finally { button.disabled = false; }
};
function renderNotePins(zoom) {
  const key = [campaignId, state.notePins, state.notePins.length ? state.story.notes : null, zoom];
  if (key.every((value, index) => value === pinsKey[index])) return;
  pinsKey = key;
  const notes = new Map(state.story.notes.map(note => [note.id, note.title]));
  const layer = $('map-note-pins');
  const focused = document.activeElement?.dataset.notePin;
  layer.replaceChildren(...state.notePins.filter(pin => notes.has(pin.noteId)).map(pin => {
    const button = document.createElement('button'), caption = document.createElement('span');
    button.type = 'button';
    button.dataset.notePin = pin.id;
    button.dataset.pixelIcon = 'pin';
    caption.textContent = pin.title || notes.get(pin.noteId);
    button.append(caption);
    button.title = caption.textContent + ' · ПКМ — убрать метку';
    button.setAttribute('aria-label', 'Открыть заметку «' + caption.textContent + '»');
    button.style.left = pin.x * zoom + 'px';
    button.style.top = pin.y * zoom + 'px';
    button.onclick = () => openStoryNote(pin.noteId);
    button.oncontextmenu = event => {
      event.preventDefault();
      pendingPinRemoval = { id: pin.id, context: currentContext() };
      $('remove-map-pin-name').textContent = caption.textContent;
      button.focus({ preventScroll: true });
      openDialog(removeMapPinDialog.id);
    };
    return button;
  }));
  if (focused) [...layer.children].find(button => button.dataset.notePin === focused)?.focus({ preventScroll: true });
}
$('pin-map-note').onclick = () => {
  if (!state.story.notes.length) return toast('Сначала создай заметку на сюжетной доске');
  $('map-note-choice').replaceChildren(...state.story.notes.map(note => new Option(note.title, note.id)));
  $('map-note-caption').value = '';
  openDialog('map-note-dialog');
};
async function beginNotePlacement(note, caption) {
  if (detachedPanel === 'characters') {
    await result(api.pinNote({ id: note.id, expectedCampaignId: campaignId }));
    return;
  }
  if (expanded && expanded !== 'map') await expandPanel(expanded);
  mapScene.hideEditor();
  setPlacement({ kind: 'note', id: note.id, context: currentContext(), name: caption || note.title, caption });
  viewport.focus({ preventScroll: true });
}
$('map-note-form').onsubmit = event => {
  event.preventDefault();
  const note = state.story.notes.find(entry => entry.id === $('map-note-choice').value);
  if (!note) return;
  closeDialog($('map-note-dialog'));
  beginNotePlacement(note, $('map-note-caption').value.trim());
};
function applyMapHistory(redo) {
  if (redo ? !canRedoMap : !canUndoMap) return;
  // The last undo/redo disables its own button. Keep shortcuts on the map when it loses focus.
  viewport.focus({ preventScroll: true });
  return result(redo ? api.redoMap(currentContext()) : api.undoMap(currentContext()));
}
$('undo-map').onclick = () => applyMapHistory(false);
$('redo-map').onclick = () => applyMapHistory(true);
$('open-player-preview').onclick = () => result(api.detach('preview'));
async function placeAt(event, entry) {
  const cell = placementCell(event);
  if (!entry) return;
  if (!cell) return toast('Выбери клетку внутри карты');
  const payload = { id: entry.id, ...cell };
  const alreadyOnMap = state.tokens.some(token => token.combatantId === entry.id);
  const response = entry.kind === 'note' ? await dispatch('map:pin', { noteId: entry.id, title: entry.caption, ...MapGeometry.cellCenter(state.map, cell.col, cell.row) }, entry.context)
    : entry.kind === 'portal' ? await dispatch('terrain:add', { kind: 'portal', name: entry.name, targetMapId: entry.targetMapId,
      exit: entry.exit, a: MapGeometry.cellCenter(state.map, cell.col, cell.row) }, entry.context)
    : entry.kind === 'item' ? await putItem(entry, cell, state.map, entry.context)
    : entry.kind === 'template' ? await dispatch('library:deploy', { ...payload, place: true }, entry.context)
    : await dispatch(alreadyOnMap ? 'token:move' : 'token:add', payload, entry.context);
  if (response?.ok) {
    setPlacement(null);
    if (entry.kind === 'actor') pickToken(entry.id);
    viewport.focus({ preventScroll: true });
  }
}
function queueMapCamera() {
  if (detachedPanel || pendingMapFrame || restoreMapCamera || !state) return;
  const mapId = state.activeMapId;
  pendingMapFrame = requestAnimationFrame(() => {
    pendingMapFrame = 0;
    if (mapId !== state.activeMapId || !boardProjection || mapMode() !== 'follow' || !viewport.clientWidth || !viewport.clientHeight) return;
    // Share the center in image coordinates so each window can project it through its own rotation.
    const center = MapGeometry.inverse(boardProjection.matrix,
      viewport.scrollLeft + viewport.clientWidth / 2, viewport.scrollTop + viewport.clientHeight / 2);
    mirrorMap({ camera: { x: center.x / boardLayout.zoom, y: center.y / boardLayout.zoom } }, mapId);
  });
}
function centerMapCamera(camera) {
  if (!boardProjection) return;
  const { x, y } = MapGeometry.transform(boardProjection.matrix, camera.x * boardLayout.zoom, camera.y * boardLayout.zoom);
  viewport.scrollTo(x - viewport.clientWidth / 2, y - viewport.clientHeight / 2);
}
let playerLabelsFrame;
function queuePlayerLabels() {
  if (playerLabelsFrame) return;
  playerLabelsFrame = requestAnimationFrame(() => {
    playerLabelsFrame = 0;
    if (!boardProjection || draggingToken) return;
    const [a, b] = boardProjection.matrix;
    arrangePlayerLabels(viewport, $('map-world'), $('map-tokens'), isPlayerMap ? undefined : Math.hypot(a, b));
    if (tokenToolsOpen) positionTokenTools();
  });
}
function paintPlayerMap() {
  if (!state) return;
  queuePlayerLabels();
  if (!boardProjection) layoutMap();
  if (mapMode() === 'follow' && mapCamera) centerMapCamera(mapCamera);
}
function resizePreview() {
  if (!isPreview) return;
  const [width, height] = previewFrameInfo?.size ?? [innerWidth, innerHeight];
  const scale = Math.min(innerWidth / width, innerHeight / height);
  document.body.style.width = width + 'px';
  document.body.style.height = height + 'px';
  document.body.style.setProperty('--preview-height', height + 'px');
  document.body.style.transform = `translate(${(innerWidth - width * scale) / 2}px, ${(innerHeight - height * scale) / 2}px) scale(${scale})`;
  document.body.classList.toggle('player-fullscreen', !!previewFrameInfo?.fullscreen);
}
if (isPreview) addEventListener('resize', () => { resizePreview(); if (state) renderMap(); });
function mapDrawingZoom() {
  return mapMode() === 'follow' ? state.map.zoom : 1;
}
function mapMode() {
  if (!mapArtwork.size()) return 'follow';
  if (isPlayerMap) return state.map.playerFit ?? 'fill';
  if (expanded === 'map') return expandedMapMode;
  return masterAutoFit ? 'fit' : 'follow';
}
function layoutMap() {
  if (!boardLayout || !viewport.clientWidth || !viewport.clientHeight) return;
  const frame = $('map-frame');
  boardProjection = MapGeometry.project({ ...boardLayout, viewportWidth: viewport.clientWidth, viewportHeight: viewport.clientHeight });
  frame.style.width = boardProjection.width + 'px';
  frame.style.height = boardProjection.height + 'px';
  const world = $('map-world');
  world.style.transform = `matrix(${boardProjection.matrix.join(',')})`;
  const [a, b, c, d] = boardProjection.matrix;
  const scaleX = Math.hypot(a, c), scaleY = Math.hypot(b, d);
  if (!isPlayerMap) {
    $('map-sounds').style.setProperty('--sound-scale', `${1 / scaleX}, ${1 / scaleY}`);
  }
  if (isPlayerMap) {
    const mapWidth = boardLayout.width * Math.abs(a) + boardLayout.height * Math.abs(c);
    world.style.setProperty('--name-space', Math.max(1, Math.min(viewport.clientWidth, mapWidth) - 8) + 'px');
    world.style.setProperty('--player-cell-scale', Math.min(scaleX, scaleY));
  }
  // Keep the player's labels in screen pixels, even on huge or rotated maps.
  const uniformScale = isPlayerMap ? 1 : Math.sqrt(scaleX * scaleY);
  world.style.setProperty('--token-label-scale-x', uniformScale / scaleX);
  world.style.setProperty('--token-label-scale-y', uniformScale / scaleY);
  const fitted = boardLayout.mode !== 'follow';
  viewport.classList.toggle('fitted-map', fitted);
  if (fitted) viewport.scrollTo(0, 0);
  updateArtworkView();
}
function updateArtworkView() {
  if (!boardProjection || !boardLayout) return;
  const { matrix } = boardProjection, { zoom } = boardLayout;
  const [a, b, c, d] = matrix;
  const { width, height } = mapImageSize();
  const { scrollLeft: x, scrollTop: y, clientWidth: w, clientHeight: h } = viewport;
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([x, y]) => MapGeometry.inverse(matrix, x, y));
  const xs = corners.map(point => point.x / zoom), ys = corners.map(point => point.y / zoom);
  mapArtwork.setViewport(Math.max(width * Math.hypot(a, b), height * Math.hypot(c, d)) * zoom * devicePixelRatio,
    { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys), zoom });
}
function mapPointAt(x, y) {
  const frame = $('map-frame').getBoundingClientRect();
  return MapGeometry.inverse(boardProjection.matrix, x - frame.left, y - frame.top);
}
function positionToken(token, map, col, row, zoom = map.zoom) {
  const size = TokenStyle.size(token.dataset.size);
  const unit = map.grid * zoom;
  const geometry = MapGeometry.gridGeometry(map);
  const previous = tokenPositions.get(token);
  if (previous?.col === col && previous.row === row && previous.zoom === zoom && previous.geometry === geometry) return;
  const { x, y } = MapGeometry.tokenCenter(map, { col, row, size });
  token.style.left = `${x * zoom - unit * size / 2}px`;
  token.style.top = `${y * zoom - unit * size / 2}px`;
  token.style.setProperty('--token-span', `${unit * size}px`);
  tokenPositions.set(token, { col, row, zoom, geometry });
}
let artworkFrame;
viewport.addEventListener('scroll', () => {
  queueMapCamera();
  queuePlayerLabels();
  if (!artworkFrame) artworkFrame = requestAnimationFrame(() => { artworkFrame = 0; updateArtworkView(); positionTokenTools(); });
}, { passive: true });
new ResizeObserver(() => {
  layoutMap();
  if (isPlayerMap) paintPlayerMap();
  else { queueMapCamera(); queuePlayerLabels(); }
}).observe(viewport);
let zoomRequest = 0;
async function changeZoom(factor, anchorX = viewport.clientWidth / 2, anchorY = viewport.clientHeight / 2) {
  if (!boardProjection) return;
  const mapId = state.activeMapId;
  const request = ++zoomRequest;
  const viewportRect = viewport.getBoundingClientRect();
  const original = mapPointAt(viewportRect.x + anchorX, viewportRect.y + anchorY);
  const oldZoom = boardLayout.zoom;
  const [a, b, c, d] = boardProjection.matrix;
  const displayedZoom = Math.min(Math.hypot(a, b), Math.hypot(c, d)) * oldZoom;
  const zoom = Math.max(0.01, Math.min(24, displayedZoom * factor));
  masterAutoFit = false;
  expandedMapMode = 'follow';
  const response = await dispatch('map:settings', { zoom });
  if (response?.ok && request === zoomRequest && mapId === state.activeMapId) {
    const { x, y } = MapGeometry.transform(boardProjection.matrix, original.x / oldZoom * zoom, original.y / oldZoom * zoom);
    viewport.scrollTo(x - anchorX, y - anchorY);
    queueMapCamera();
  }
}
$('zoom-in').onclick = () => changeZoom(1.25);
$('zoom-out').onclick = () => changeZoom(1 / 1.25);
$('fit-map').onclick = () => {
  if (expanded === 'map') expandedMapMode = 'fit';
  else masterAutoFit = true;
  renderMap();
};
function rotateMap(delta) {
  const rotation = ((state.map.rotation ?? 0) + delta + 360) % 360;
  dispatch('map:settings', { rotation });
}
$('rotate-map-left').onclick = () => rotateMap(-90);
$('rotate-map-right').onclick = () => rotateMap(90);
const rotatePlayerMap = delta => result(api.rotatePlayerMap(delta, currentContext()));
$('rotate-player-left').onclick = () => rotatePlayerMap(-90);
$('rotate-player-right').onclick = () => rotatePlayerMap(90);
viewport.addEventListener('wheel', e => {
  if (isPlayerMap) { e.preventDefault(); return; }
  if (mapTools?.wheel(e)) return;
  if (!e.ctrlKey) return;
  e.preventDefault();
  const rect = viewport.getBoundingClientRect();
  changeZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left, e.clientY - rect.top);
}, { passive: false });
viewport.addEventListener('pointerdown', e => {
  if (isPlayerMap || e.button !== 0 || !boardProjection) return;
  if (mapTools?.pointerDown(e)) return;
  if (mapWorkbench?.pointerDown(e)) return;
  if (e.target.closest('[data-door-id], [data-note-pin], button[data-portal-id]')) return;
  if (placement) {
    e.preventDefault();
    placeAt(e, placement);
    return;
  }
  if (mapScene.pointerDown(e, currentContext())) return;
  if (e.target.closest('[data-map-sound]')) return;
  if (e.shiftKey && !detachedPanel) {
    const point = mapPointAt(e.clientX, e.clientY);
    if (point.x < 0 || point.y < 0 || point.x >= boardLayout.width || point.y >= boardLayout.height) return;
    e.preventDefault();
    const zoom = mapDrawingZoom();
    const ping = { x: point.x / zoom, y: point.y / zoom };
    showMapPing(ping);
    mirrorMap({ ping });
    return;
  }
  if (e.target.closest('[data-token]') || e.target === viewport) return;
  pickToken(null);
  viewport.focus({ preventScroll: true });
  const { scrollLeft, scrollTop } = viewport;
  const startX = e.clientX, startY = e.clientY;
  viewport.classList.add('panning');
  viewport.setPointerCapture(e.pointerId);
  const move = event => viewport.scrollTo(scrollLeft - event.clientX + startX, scrollTop - event.clientY + startY);
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('lostpointercapture', () => {
    viewport.removeEventListener('pointermove', move);
    viewport.classList.remove('panning');
  }, { once: true });
});
function showMapPing({ x, y }) {
  if (!state || (isPlayerMap && playerBlackout)) return;
  $('map-world').querySelector('.map-ping')?.remove();
  const ping = document.createElement('span');
  ping.className = 'map-ping';
  const zoom = mapDrawingZoom();
  ping.style.left = x * zoom + 'px';
  ping.style.top = y * zoom + 'px';
  $('map-world').append(ping);
  setTimeout(() => ping.remove(), 1200);
}
const playerNameMin = $('player-name-min'), playerOutline = $('player-outline'), playerColor = $('player-outline-color');
const playerSample = $('player-token-sample');
function previewPlayerTokens() {
  const size = playerNameMin.valueAsNumber;
  $('player-name-value').value = size + ' пикс.';
  playerNameMin.setAttribute('aria-valuetext', size + ' пикс.');
  playerColor.hidden = playerOutline.value !== 'custom';
  playerTokenStyle(playerSample, { playerNameMin: size, playerOutline: playerOutline.value, playerOutlineColor: playerColor.value });
}
function syncPlayerTokens() {
  const face = playerSample.querySelector('.token-face');
  if (!face.firstChild) face.innerHTML = playerRim('sapphire') + avatar({ name: 'Эль' }, 'token-body') + frameMarkup('sapphire');
  playerNameMin.value = TokenStyle.playerNameMin(state.map.playerNameMin);
  playerOutline.value = TokenStyle.playerOutline(state.map.playerOutline);
  playerColor.value = TokenStyle.outlineColor(state.map.playerOutlineColor);
  previewPlayerTokens();
}
for (const [control, key] of [[playerNameMin, 'playerNameMin'], [playerOutline, 'playerOutline'], [playerColor, 'playerOutlineColor']]) {
  control.oninput = previewPlayerTokens;
  control.onchange = async () => {
    const value = control === playerNameMin ? control.valueAsNumber : control.value;
    if (!(await dispatch('map:settings', { [key]: value }, playerSettingsContext))?.ok) syncPlayerTokens();
  };
}
$('player-settings').onclick = () => {
  playerSettingsContext = currentContext();
  syncPlayerTokens();
  $('toggle-player-health').checked = state.map.playerHealth !== false;
  $('toggle-player-grid').checked = state.map.playerGrid ?? state.map.visible;
  $('toggle-player-blackout').checked = playerBlackout;
  $('player-fit').value = state.map.playerFit ?? 'fill';
  $('player-rotation').value = state.map.playerRotation ?? '';
  openDialog('player-dialog');
  updatePlayerLink('status');
};
let playerLinkBusy = false;
async function updatePlayerLink(action) {
  if (playerLinkBusy) return;
  const address = $('lan-address');
  playerLinkBusy = true;
  for (const id of ['lan-start', 'lan-stop', 'lan-copy']) $(id).disabled = true;
  try {
    const response = await result(api.playerLink(action, address.value));
    if (!response?.ok) return;
    const { addresses, url, qr } = response;
    const saved = address.value;
    address.replaceChildren(...(addresses.length ? addresses.map(value => new Option(value, value))
      : [new Option('Локальная сеть недоступна', '')]));
    if (addresses.includes(saved)) address.value = saved;
    address.disabled = !!url || !addresses.length;
    $('lan-start').hidden = !!url;
    for (const id of ['lan-stop', 'lan-copy', 'lan-url', 'lan-qr']) $(id).hidden = !url;
    $('lan-url').value = url;
    if (qr) $('lan-qr').src = qr;
    else $('lan-qr').removeAttribute('src');
    if (action === 'copy' && url) toast('Ссылка скопирована');
  } finally {
    playerLinkBusy = false;
    $('lan-start').disabled = !address.value;
    $('lan-stop').disabled = $('lan-copy').disabled = false;
  }
}
for (const action of ['start', 'stop', 'copy']) $(`lan-${action}`).onclick = () => updatePlayerLink(action);
$('toggle-player-health').onchange = e => dispatch('map:settings', { playerHealth: e.target.checked }, playerSettingsContext);
$('toggle-player-grid').onchange = e => dispatch('map:settings', { playerGrid: e.target.checked }, playerSettingsContext);
$('player-fit').onchange = e => dispatch('map:settings', { playerFit: e.target.value }, playerSettingsContext);
$('player-rotation').onchange = async e => {
  const value = e.target.value;
  if (!(await dispatch('map:settings', { playerRotation: value === '' ? null : Number(value) }, playerSettingsContext))?.ok) {
    e.target.value = state.map.playerRotation ?? '';
  }
};
$('toggle-player-blackout').onchange = e => {
  playerBlackout = e.target.checked;
  $('player-settings').setAttribute('aria-pressed', String(playerBlackout));
  mirrorMap({ blackout: playerBlackout });
};
viewport.addEventListener('dragover', e => {
  if (!isPlayerMap) e.preventDefault();
});
viewport.addEventListener('drop', async e => {
  e.preventDefault();
  if (isPlayerMap) return;
  if (mapScene.dropSound(e)) return;
  if (e.dataTransfer.types.includes(tokenDragType)) {
    let dragged;
    try { dragged = JSON.parse(e.dataTransfer.getData(tokenDragType)); } catch { return; }
    if (dragged?.kind === 'actor' && typeof dragged.id === 'string' &&
        dragged.expectedBattleId === state.activeBattleId && dragged.expectedMapId === state.activeMapId) {
      placeAt(e, { ...dragged, context: currentContext() });
    }
  } else {
    const link = droppedDndLink(e.dataTransfer, 'item');
    if (link) {
      const context = currentContext(), map = state.map, cell = placementCell(e);
      if (!cell) return;
      const item = await readDndCard(link, 'item');
      if (item) await putItem(item, cell, map, context);
    } else if (e.dataTransfer.files[0]) loadMap(api.importDrop(e.dataTransfer.files[0], 'image'));
  }
});
function renderShortcutSettings(bindings = shortcutBindings) {
  $('shortcut-error').textContent = '';
  $('shortcut-bindings').replaceChildren(...DmShortcuts.definitions.map(([id, , name]) => {
    const label = document.createElement('label');
    label.textContent = name;
    const select = document.createElement('select');
    select.name = id;
    select.replaceChildren(...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', letter => new Option('Ctrl + Alt + ' + letter, letter)));
    select.value = bindings[id];
    label.append(select);
    return label;
  }));
}
function openShortcutSettings() {
  if ($('screen-settings-dialog').open) closeDialog($('screen-settings-dialog'));
  renderShortcutSettings();
  openDialog('shortcuts-dialog');
}
function updateShortcuts(bindings) {
  shortcutBindings = bindings;
  const buttons = { dice: 'toggle-dice-menu', search: 'open-campaign-search', journal: 'open-journal', 'next-turn': 'next-turn',
    'new-combatant': 'add-combatant', 'round-events': 'open-round-events', 'reference-new': 'new-reference-tab',
    'reference-address': 'reference-query', music: 'play-pause', scenes: 'open-session-scenes' };
  for (const [id, , title] of DmShortcuts.definitions) {
    if (!buttons[id]) continue;
    const element = $(buttons[id]);
    element.title = `${title} · Ctrl + Alt + ${bindings[id]}`;
    element.setAttribute('aria-keyshortcuts', 'Control+Alt+' + bindings[id]);
  }
}
$('open-shortcuts').onclick = openShortcutSettings;
$('reset-shortcuts').onclick = () => renderShortcutSettings(DmShortcuts.defaults);
$('shortcuts-form').onsubmit = async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  if (!DmShortcuts.validateShortcuts(values)) {
    const repeated = Object.values(values).filter((letter, index, all) => all.indexOf(letter) < index);
    $('shortcut-error').textContent = 'Эти буквы уже заняты: ' + [...new Set(repeated)].join(', ');
    return;
  }
  const response = await api.setShortcuts(values);
  if (response?.ok) closeDialog($('shortcuts-dialog'));
  else $('shortcut-error').textContent = response?.error ?? 'Не удалось сохранить сочетания.';
};
async function runReferenceCommand(command) {
  if (!detachedPanel && detached.includes('info') &&
      (await result(api.workspaceCommand({ panel: 'info', command })))?.sent) return;
  if (expanded && expanded !== 'info') await expandPanel(expanded);
  if (command === 'reference-address') {
    $('reference-query').focus();
    $('reference-query').select();
  } else await result(api.referenceAction(command === 'reference-new' ? 'new-tab' : 'close-tab'));
}
function runShortcut(command) {
  if (!state || isPlayerMap || document.querySelector('dialog[open]') || draggingToken) return;
  if (detachedPanel && command !== 'fullscreen' && !(detachedPanel === 'combat' && command === 'dice') &&
      !(detachedPanel === 'info' && command.startsWith('reference-'))) {
    return result(api.masterShortcut(command));
  }
  if (command.startsWith('reference-')) return runReferenceCommand(command);
  const controls = { dice: 'toggle-dice-menu', search: 'open-campaign-search', journal: 'open-journal', 'next-turn': 'next-turn',
    'new-combatant': 'add-combatant', 'round-events': 'open-round-events', music: 'play-pause', scenes: 'open-session-scenes' };
  if (controls[command]) return $(controls[command]).click();
  if (command === 'shortcut-help') return openShortcutSettings();
  if (command === 'workspace') return changeWorkspace(workspaceMode() === 'game' ? 'preparation' : 'game');
  if (command === 'fullscreen') return result(api.fullscreen());
  if (command === 'fog') return mapScene.toggleFog();
  if (command === 'blackout' && (detached.includes('map') || detached.includes('lan'))) {
    $('toggle-player-blackout').checked = !playerBlackout;
    $('toggle-player-blackout').dispatchEvent(new Event('change'));
  }
}
document.addEventListener('keydown', e => {
  if (soundTools?.shortcut(e)) return;
  const modal = document.querySelector('dialog[open]');
  const command = !isPlayerMap && DmShortcuts.matchShortcut(e, shortcutBindings);
  if (command && !modal) {
    e.preventDefault();
    if (!e.repeat) runShortcut(command);
    return;
  }
  if (isPlayerMap && !isPreview && !modal && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
      ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    if (!e.repeat && state) rotatePlayerMap(e.key === 'ArrowLeft' ? -90 : 90);
    return;
  }
  const onMap = !isPlayerMap && !modal && e.target.closest('#map-viewport');
  if (onMap && e.code === 'Space' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
      (e.target === viewport || e.target.matches('[data-token]'))) {
    const token = e.target.closest('[data-token]') ?? $('map-tokens').querySelector('[data-token]:hover');
    if (e.repeat ? token || selectedMapToken() : toggleTokenTools(token)) {
      e.preventDefault();
      return;
    }
  }
  if (onMap && draggingToken && !e.repeat && e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    rulerShortcut?.(e.altKey);
    return;
  }
  if (!isPlayerMap && !modal && e.target.closest('.map') && !draggingToken &&
      !e.target.closest('input, textarea, [contenteditable=true]') && !e.altKey &&
      (e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY' && !e.shiftKey)) {
    e.preventDefault();
    applyMapHistory(e.shiftKey || e.code === 'KeyY');
    return;
  }
  if (onMap && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat) {
    if (e.key === 'Backspace' && selectedToken && selectedTokens.size === 1 && !draggingToken && !mapScene.isEditing()) {
      e.preventDefault();
      dispatch('token:remove', { id: selectedToken });
      return;
    }
    if (e.code === 'KeyF') { e.preventDefault(); mapScene.toggleFog(); return; }
  }
  if (e.key === 'Escape' && !modal) {
    if ($('dice-menu').matches(':popover-open')) return;
    if (tutorial?.stop()) { e.preventDefault(); return; }
    if (cancelEventCells) { e.preventDefault(); cancelEventCells(); return; }
    if (cancelTokenDrag) { e.preventDefault(); cancelTokenDrag(); return; }
    if (mapWorkbench?.closeGroup(true) || mapWorkbench?.closeZone()) { e.preventDefault(); return; }
    if (mapTools?.close()) { e.preventDefault(); return; }
    if (placement) { e.preventDefault(); setPlacement(null); return; }
    if (mapScene.hideEditor()) { e.preventDefault(); return; }
    if (e.target.closest('.map-view') && (selectedTokens.size > 1 || tokenSelection?.close())) {
      e.preventDefault();
      tokenSelection?.close();
      pickToken(null);
      viewport.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('.map-view') && !$('token-tools-inline').hidden) {
      e.preventDefault();
      pickToken(selectedToken, false);
      selectedMapToken()?.focus({ preventScroll: true });
      return;
    }
    if (!isPlayerMap && state && !e.repeat) {
      e.preventDefault();
      if (detachedPanel) result(api.openMasterSettings());
      else $('screen-settings').click();
    }
    else if (isPlayerMap && document.body.classList.contains('player-fullscreen')) result(api.fullscreen());
  }
  if (e.key === 'F11') { e.preventDefault(); result(api.fullscreen()); }
  if (!isPlayerMap && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) {
    if (e.target.closest('.combat') || mapScene.pastingSound()) return;
    e.preventDefault();
    if (charactersTab === 'notes' && document.activeElement?.closest('#story')) return storyBoard.pasteNewNote();
    if (charactersTab === 'gallery' && (!expanded || expanded === 'characters') && !document.activeElement?.closest('[data-panel="map"]')) {
      importGallery(api.pasteImage());
    } else loadMap(api.pasteImage());
  }
});
$('map-tokens').addEventListener('dblclick', e => {
  const token = e.target.closest('[data-token]');
  if (token && !isPlayerMap && !placement && !mapScene.isEditing()) askRemoveToken(token.dataset.token);
});
$('map-tokens').addEventListener('focusin', e => {
  if (!isPlayerMap && e.target.dataset.token && !selectedTokens.has(e.target.dataset.token)) pickToken(e.target.dataset.token);
});
function drawMovementRuler(map, cells, blocked, size, budget) {
  const layer = $('movement-ruler');
  const frame = $('map-frame').getBoundingClientRect(), view = viewport.getBoundingClientRect();
  const [a, b, c, d, x, y] = boardProjection.matrix;
  const points = cells.map(cell => {
    const center = MapGeometry.tokenCenter(map, { ...cell, size });
    return { x: (a * center.x + c * center.y) * boardLayout.zoom + x + frame.left - view.left,
      y: (b * center.x + d * center.y) * boardLayout.zoom + y + frame.top - view.top };
  });
  layer.hidden = false;
  layer.style.left = viewport.scrollLeft + 'px';
  layer.style.top = viewport.scrollTop + 'px';
  layer.style.width = viewport.clientWidth + 'px';
  layer.style.height = viewport.clientHeight + 'px';
  layer.dataset.blocked = String(blocked);
  layer.querySelector('polyline').setAttribute('points', points.map(point => `${point.x},${point.y}`).join(' '));
  const label = layer.querySelector('output');
  const cost = MapGeometry.movementCost(map, cells, state.zones, size);
  const remaining = budget == null ? null : budget - cost;
  const description = mapDistance(cost) + (blocked ? ' · преграда' : remaining < 0
    ? ' · сверх запаса ' + mapDistance(-remaining) : remaining == null ? '' : ' · осталось ' + mapDistance(remaining));
  if (label.textContent !== description) label.textContent = description;
  layer.dataset.overBudget = String(remaining < 0);
  const end = points.at(-1);
  label.style.left = Math.max(0, Math.min(end.x + 10, viewport.clientWidth - label.offsetWidth - 2)) + 'px';
  label.style.top = Math.max(0, Math.min(end.y - 32, viewport.clientHeight - label.offsetHeight - 2)) + 'px';
}
$('map-tokens').addEventListener('pointerdown', e => {
  const token = e.target.closest('[data-token]'); if (!token || isPlayerMap || placement || mapTools?.active() || mapScene.isEditing() || e.shiftKey || e.button !== 0 || !boardProjection) return;
  const id = token.dataset.token, m = { ...state.map }, z = mapDrawingZoom();
  const original = state.tokens.find(t => t.combatantId === id);
  if (!original) return;
  if (selectedTokens.size > 1 && selectedTokens.has(id)) return dragTokenGroup(e, token, original, m, z);
  draggingToken = true;
  token.focus({ preventScroll: true });
  pickToken(id);
  e.preventDefault(); token.classList.add('dragging'); token.setPointerCapture(e.pointerId);
  const context = currentContext();
  const revision = state.revision;
  const previewsFog = state.fog.enabled && state.visionOrigins.includes(id);
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const waypoints = [];
  const actor = mapActors().get(id), size = TokenStyle.size(actor?.tokenSize);
  const budget = state.turn === id
    ? (actor?.speed ?? RulesProfile.fromDisplay(state.rules.speed, state.rules)) - (state.movementUsed ?? 0) : null;
  const movementSound = SoundLibrary.moveSound(actor?.movementSound);
  const grab = mapPointAt(e.clientX, e.clientY);
  const anchor = (m.gridType ?? 'square') === 'square' ? MapGeometry.cellCenter(m, original.col, original.row) : MapGeometry.tokenCenter(m, original);
  const grabX = grab.x / z - anchor.x, grabY = grab.y / z - anchor.y;
  let lastStep = -Infinity;
  let position = original, cursor = original, moved = false, blocked = false, moveFrame = 0, pendingInput;
  const mirrors = () => detached.some(panel => panel === 'map' || panel === 'preview' || panel === 'lan');
  const sameCell = (a, b) => a.col === b.col && a.row === b.row;
  const refresh = () => {
    blocked = MapGeometry.routeBlocked(m, MapGeometry.blockingWalls(state.terrain), [original, ...waypoints, cursor], size);
    if (!blocked && !sameCell(position, cursor)) {
      moved = true;
      position = cursor;
    }
    drawMovementRuler(m, [original, ...waypoints, position], blocked, size, budget);
    positionToken(token, m, position.col, position.row, z);
    const preview = { id, ...position, waypoints };
    if (previewsFog) mapScene.previewFog(state, boardLayout, new Map([[id, preview]]));
    if (mirrors() && !original.hidden) mirrorMap({ token: preview }, context.expectedMapId);
  };
  const moveNow = event => {
    const point = mapPointAt(event.clientX, event.clientY);
    const target = MapGeometry.cellAt(m, point.x / z - grabX, point.y / z - grabY);
    if (sameCell(target, cursor)) return;
    cursor = target;
    const previous = position;
    refresh();
    if (event.ctrlKey && !sameCell(previous, position) && event.timeStamp - lastStep >= 140 && movementSound !== 'none') {
      lastStep = event.timeStamp;
      retro?.play(movementSound, 'movement');
    }
  };
  const flushMove = () => {
    if (moveFrame) cancelAnimationFrame(moveFrame);
    moveFrame = 0;
    if (pendingInput) {
      const event = pendingInput;
      pendingInput = null;
      moveNow(event);
    }
  };
  const move = event => {
    pendingInput = event;
    if (!moveFrame) moveFrame = requestAnimationFrame(flushMove);
  };
  rulerShortcut = undo => {
    flushMove();
    if (undo && waypoints.length) {
      waypoints.pop();
      position = waypoints.at(-1) ?? original;
    } else if (!undo && waypoints.length < 32 && !sameCell(position, waypoints.at(-1) ?? original)) {
      waypoints.push({ col: position.col, row: position.row });
    }
    refresh();
  };
  const finish = async commit => {
    if (commit) flushMove();
    else if (moveFrame) cancelAnimationFrame(moveFrame);
    listeners.abort();
    draggingToken = false; token.classList.remove('dragging');
    cancelTokenDrag = null;
    rulerShortcut = null;
    $('movement-ruler').hidden = true;
    positionTokenTools();
    if (commit && (waypoints.length || !sameCell(position, original))) {
      if (!(await dispatch('token:move', { id, col: position.col, row: position.row, waypoints }, context))?.ok) renderMap();
    }
    else if (moved || revision !== state.revision) renderMap();
    if (commit && blocked) toast('Проход перекрыт');
    if (mirrors()) mirrorMap({ token: null }, context.expectedMapId);
  };
  const cancel = () => finish(false);
  cancelTokenDrag = cancel;
  token.addEventListener('pointermove', move, options);
  token.addEventListener('pointerup', () => finish(true), options);
  token.addEventListener('pointercancel', cancel, options);
  token.addEventListener('lostpointercapture', cancel, options);
});
function dragTokenGroup(event, anchor, origin, map, zoom) {
  const id = anchor.dataset.token, ids = new Set(selectedTokens);
  const actors = mapActors();
  const tokens = state.tokens.map(token => ({ ...token, size: TokenStyle.size(actors.get(token.combatantId)?.tokenSize) }));
  const nodes = new Map([...$('map-tokens').children].filter(token => ids.has(token.dataset.token))
    .map(token => [token.dataset.token, token]));
  const pointer = event.pointerId, context = currentContext();
  const grab = mapPointAt(event.clientX, event.clientY), source = MapGeometry.cellCenter(map, origin.col, origin.row);
  const originOfSight = state.fog.enabled && state.visionOrigins.some(id => ids.has(id));
  const listeners = new AbortController(), options = { signal: listeners.signal };
  let destination = origin, positions = [], pending, frame = 0;
  const mirrors = () => detached.some(panel => panel === 'map' || panel === 'preview' || panel === 'lan');
  draggingToken = true;
  anchor.focus({ preventScroll: true });
  selectTokens(ids, id, true);
  event.preventDefault();
  anchor.setPointerCapture(pointer);
  for (const node of nodes.values()) node.classList.add('dragging');
  function flush() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!pending) return;
    const point = mapPointAt(pending.clientX, pending.clientY);
    pending = null;
    const next = MapGeometry.cellAt(map, source.x + (point.x - grab.x) / zoom, source.y + (point.y - grab.y) / zoom);
    if (next.col === destination.col && next.row === destination.row) return;
    destination = next;
    positions = MapGeometry.groupMove(map, MapGeometry.blockingWalls(state.terrain), tokens, ids, id, destination);
    const preview = new Map(positions.map(cell => [cell.id, cell]));
    for (const original of tokens) {
      const node = nodes.get(original.combatantId);
      if (!node) continue;
      const cell = preview.get(original.combatantId) ?? original;
      positionToken(node, map, cell.col, cell.row, zoom);
      node.classList.toggle('movement-blocked', cell.blocked === true);
    }
    const cell = preview.get(id) ?? origin;
    drawMovementRuler(map, [origin, cell], !!cell.blocked, TokenStyle.size(actors.get(id)?.tokenSize), null);
    if (originOfSight) mapScene.previewFog(state, boardLayout, preview);
    if (mirrors()) mirrorMap({ tokens: positions }, context.expectedMapId);
  }
  async function finish(commit) {
    if (commit) flush();
    else if (frame) cancelAnimationFrame(frame);
    listeners.abort();
    if (anchor.hasPointerCapture(pointer)) anchor.releasePointerCapture(pointer);
    draggingToken = false;
    cancelTokenDrag = null;
    for (const node of nodes.values()) node.classList.remove('dragging', 'movement-blocked');
    $('movement-ruler').hidden = true;
    if (commit && positions.length) {
      const response = await dispatch('token:move-group', { ids: [...ids], anchor: id, col: destination.col, row: destination.row }, context);
      if (response?.blocked) toast(`У преграды остановились: ${response.blocked}`);
      if (!response?.ok) renderMap();
    } else renderMap();
    if (mirrors()) mirrorMap({ tokens: null }, context.expectedMapId);
    positionTokenTools();
  }
  cancelTokenDrag = () => finish(false);
  anchor.addEventListener('pointermove', event => {
    if (event.pointerId === pointer) { pending = event; if (!frame) frame = requestAnimationFrame(flush); }
  }, options);
  anchor.addEventListener('pointerup', event => { if (event.pointerId === pointer) { pending = event; finish(true); } }, options);
  anchor.addEventListener('pointercancel', cancelTokenDrag, options);
  anchor.addEventListener('lostpointercapture', cancelTokenDrag, options);
}
$('import-audio').onclick = async () => {
  const context = currentContext(), folder = currentFolder;
  const r = await result(api.importFile('audio'));
  if (r?.asset) {
    $('track-search').value = '';
    dispatch('music:add', { title: r.title, asset: r.asset, folder }, context);
  }
};
$('add-folder').onclick = () => askText('Новая папка', 'Название папки', '', async name => { await dispatch('music:folder', { name }); currentFolder = name; renderMusic(); });
const mp3Form = $('mp3-form'), mp3Link = $('mp3-link');
function syncDesktopSettings(preferences) {
  if (!preferences) return;
  desktopPreferences = preferences;
  $('startup-window-mode').value = preferences.startMode;
  const fullscreen = preferences.startMode === 'fullscreen';
  $('welcome-window-mode').setAttribute('aria-pressed', String(fullscreen));
  $('welcome-window-mode-label').textContent = fullscreen ? 'вкл.' : 'выкл.';
  combatTracker?.setDensity(preferences.combatDensity);
  $('hide-new-tokens').checked = preferences.hideNewTokens;
  $('random-token-frames').checked = preferences.randomTokenFrames;
  $('mp3-folder-path').textContent = preferences.musicFolder || 'Папка ещё не выбрана.';
}
async function saveStartupMode(startMode) {
  const response = await result(api.desktopSettings({ startMode }));
  syncDesktopSettings(response?.preferences ?? desktopPreferences);
}
$('startup-window-mode').onchange = event => saveStartupMode(event.target.value);
$('welcome-window-mode').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await saveStartupMode(desktopPreferences.startMode === 'fullscreen' ? 'window' : 'fullscreen'); }
  finally { button.disabled = false; }
};
for (const [id, key] of [['hide-new-tokens', 'hideNewTokens'], ['random-token-frames', 'randomTokenFrames']]) {
  $(id).onchange = async event => syncDesktopSettings((await result(api.desktopSettings({ [key]: event.target.checked })))?.preferences ?? desktopPreferences);
}
function openMp3(download) {
  if (download && musicBusy) return toast('Трек уже загружается');
  mp3Form.reset();
  mp3Link.disabled = !download;
  $('mp3-link-field').hidden = !download;
  $('mp3-title').textContent = download ? 'MP3 с YouTube' : 'Качество и папка MP3';
  $('mp3-submit').textContent = download ? 'Скачать MP3' : 'Сохранить';
  $('mp3-destination').textContent = download ? `В Адвентуриконе трек появится в категории «${currentFolder}».` : '';
  $('mp3-destination').hidden = !download;
  mp3Form.elements.bitrate.value = desktopPreferences.bitrate;
  mp3Form.elements.musicMode.value = desktopPreferences.musicMode;
  mp3Form.elements.musicMode.onchange();
  openDialog('mp3-dialog');
  if (download) mp3Link.focus();
}
mp3Form.elements.musicMode.onchange = () => {
  $('mp3-folder-settings').hidden = mp3Form.elements.musicMode.value === 'library';
};
$('mp3-choose-folder').onclick = async () => syncDesktopSettings((await result(api.chooseMp3Folder()))?.preferences);
$('open-mp3-settings').onclick = () => { closeDialog($('screen-settings-dialog')); openMp3(false); };
$('import-youtube').onclick = () => openMp3(true);
mp3Form.onsubmit = async event => {
  event.preventDefault();
  const options = { bitrate: Number(mp3Form.elements.bitrate.value), musicMode: mp3Form.elements.musicMode.value };
  if (!mp3Link.disabled && options.musicMode !== 'library' && !desktopPreferences.musicFolder) return toast('Выбери папку для MP3');
  if (!mp3Link.disabled) {
    closeDialog($('mp3-dialog'));
    return result(api.downloadMusic(mp3Link.value.trim(), currentFolder, options));
  }
  const response = await result(api.desktopSettings(options));
  if (response?.ok) {
    syncDesktopSettings(response.preferences);
    closeDialog($('mp3-dialog'));
    openDialog('screen-settings-dialog');
  }
};
$('cancel-music').onclick = () => result(api.cancelMusic());
$('text-form').onsubmit = e => { e.preventDefault(); const value = $('text-dialog-input').value.trim(); if (value) { const cb = textSubmit; closeDialog($('text-dialog')); Promise.resolve(cb(value)).catch(err => toast(err.message)); } };
$('track-list').addEventListener('change', e => { if (e.target.dataset.moveTrack) dispatch('music:move', { id: e.target.dataset.moveTrack, folder: e.target.value }); });
$('play-pause').onclick = () => {
  if (!state.music.current && state.music.tracks.length) dispatch('music:play', { id: state.music.tracks.find(t => t.folder === currentFolder)?.id || state.music.tracks[0].id });
  else dispatch('music:settings', { playing: !state.music.playing });
};
$('stop-music').onclick = () => dispatch('music:stop');
$('loop-music').onclick = () => dispatch('music:settings', { loop: !state.music.loop });
$('music-seek').oninput = event => {
  seekingTrack = true;
  $('music-time').textContent = trackClock(Number(event.target.value));
};
$('music-seek').onchange = event => {
  const request = { campaignId, trackId: state.music.current, time: Number(event.target.value) };
  seekingTrack = false;
  if (detachedPanel) result(api.seekMusic(request));
  else seekTrack(request);
};
for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'emptied', 'seeked']) {
  if (!detachedPanel) $('audio').addEventListener(event, reportMusicPosition);
}
$('volume').oninput = e => {
  if (detachedPanel) return;
  cancelMusicFade?.();
  $('audio').volume = Number(e.target.value) / 100;
};
$('volume').onchange = e => dispatch('music:settings', { volume: Number(e.target.value) / 100 });
$('audio').onended = () => { if (!state.music.loop) dispatch('music:settings', { playing: false }); };
$('audio').onerror = () => { if (state?.music.playing) { toast('Аудиофайл недоступен или имеет неподдерживаемый формат'); dispatch('music:settings', { playing: false }); } };
$('help').onclick = () => openDialog('help-dialog');
$('quit-adventuricon').onclick = () => result(api.quit());
$('screen-fullscreen').onclick = () => result(api.fullscreen());
function renderMainFullscreen(active) {
  if (detachedPanel) return;
  const button = $('screen-fullscreen');
  button.hidden = false;
  button.setAttribute('aria-pressed', String(active));
  const label = active ? 'Выйти из полного экрана' : 'Перейти в полноэкранный режим';
  button.title = `${label} · F11`;
  button.setAttribute('aria-label', label);
}
document.querySelectorAll('dialog').forEach(dialog => {
  let startedOnBackdrop = false;
  const onBackdrop = event => {
    if (event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom;
  };
  dialog.addEventListener('pointerdown', event => { startedOnBackdrop = event.button === 0 && onBackdrop(event); });
  dialog.addEventListener('pointercancel', () => { startedOnBackdrop = false; });
  dialog.addEventListener('click', event => {
    if (startedOnBackdrop && onBackdrop(event)) closeDialog(dialog);
    startedOnBackdrop = false;
  });
  dialog.addEventListener('close', () => { startedOnBackdrop = false; syncRemoteBounds(); });
});
function updateUI(status) {
  currentUpdate = status;
  const button = $('updates');
  button.dataset.phase = status.phase;
  button.dataset.pixelIcon = status.phase === 'available' ? 'download' : status.phase === 'releases' ? 'external' : 'repeat';
  const label = status.phase === 'available' ? `Версия ${status.version}`
    : status.phase === 'downloaded' ? 'Установить обновление'
      : ['checking', 'downloading', 'releases'].includes(status.phase) ? status.text.replace(/\s+↗$/, '') : 'Обновления';
  $('update-action-label').textContent = label;
  button.setAttribute('aria-label', label === 'Обновления' ? 'Проверить обновления' : label);
  button.title = button.getAttribute('aria-label');
}
function updateMusicStatus(status) {
  musicBusy = ['loading', 'stopping'].includes(status.phase);
  $('music-transfer').hidden = !status.text;
  $('music-status').textContent = status.text;
  $('cancel-music').hidden = status.phase !== 'loading';
  $('import-youtube').disabled = musicBusy;
  const progress = $('music-progress');
  progress.hidden = !musicBusy;
  if (Number.isFinite(status.percent)) progress.value = status.percent;
  else progress.removeAttribute('value');
}
async function focusToken(id) {
  if (detachedPanel) return;
  if (expanded && expanded !== 'map') await expandPanel(expanded);
  const token = [...$('map-tokens').children].find(button => button.dataset.token === id);
  if (!token) return;
  token.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  token.focus({ preventScroll: true });
}
$('updates').onclick = () => result(api.update(currentUpdate?.phase === 'available' ? 'download' : currentUpdate?.phase === 'downloaded' ? 'install' : 'check'));
api.onStatus(status => {
  if (status.scope === 'save-failed') return toast(status.text);
  if (status.scope === 'scene-opened' && !detachedPanel) {
    sessionTools.sceneOpened(state.scenes.find(scene => scene.id === status.id));
    return;
  }
  if (status.scope === 'update') { updateUI(status); if (['available', 'downloaded', 'error', 'latest'].includes(status.phase)) toast(status.text); }
  else if (status.scope === 'appearance-theme') renderTheme(status.theme);
  else if (status.scope === 'desktop-settings') syncDesktopSettings(status.preferences);
  else if (status.scope === 'main-fullscreen') renderMainFullscreen(status.active);
  else if (status.scope === 'player-frame' && isPreview) {
    previewFrameInfo = status.frame;
    resizePreview();
    if (state) renderMap();
  }
  else if (status.scope === 'music') updateMusicStatus(status);
  else if (status.scope === 'shortcuts') updateShortcuts(status.bindings);
  else if (status.scope === 'sound-preferences') soundTools?.apply(status.preferences);
  else if (status.scope === 'soundpad-import') soundTools?.importStatus(status);
  else if (status.scope === 'map-sound-import' && $('map-sound-dialog').open) {
    $('map-sound-progress').textContent = status.text;
  }
  else if (status.scope === 'retro-sound') soundTools?.status(status);
  else if (status.scope === 'sound-pad-state') soundTools?.setActive(status.ids, status.playing);
  else if (status.scope === 'music-position') { musicPosition = status; renderMusicPosition(); }
  else if (status.scope === 'music-seek' && !detachedPanel) seekTrack(status);
  else if (status.scope === 'shortcut') runShortcut(status.command);
  else if (status.scope === 'open-settings' && !document.querySelector('dialog[open]')) $('screen-settings').click();
  else if (status.scope === 'workspace-command') {
    if (status.command === 'note') openStoryNote(status.id);
    else if (status.command === 'actor') focusCombatant(status.id);
    else if (!document.querySelector('dialog[open]')) runReferenceCommand(status.command);
  }
  else if (status.scope === 'round-events') {
    if (!isPlayerMap) {
      campaignTools.remind(status.events);
      toast(status.events.map(entry => `Раунд ${entry.round}. ${entry.title}`).join('\n'));
    }
  }
  else if (status.scope === 'zone-events') toast(status.zones.map(zone => zone.message ? `${zone.title} · ${zone.message}` : zone.title).join('\n'));
  else if (status.scope === 'map-focus') focusToken(status.id);
  else if (status.scope === 'map-place' && !detachedPanel) beginPlacement(status.kind, status.id, status);
  else if (status.scope === 'map-pin-start' && !detachedPanel) {
    const note = state.story.notes.find(note => note.id === status.id);
    if (note) beginNotePlacement(note);
  }
  else if (status.scope === 'reference') {
    reference = status;
    if (!isPlayerMap && state) renderCampaignSites();
  }
  else if (status.scope === 'player-fullscreen' && isPlayerMap) {
    document.body.classList.toggle('player-fullscreen', status.active);
    renderMap();
  }
  else if (status.scope === 'map-preview' && isPlayerMap) {
    if (status.mapId !== state?.activeMapId) return;
    mapCamera = status.camera;
    playerBlackout = status.blackout;
    $('player-blackout').hidden = !playerBlackout;
    if (Object.hasOwn(status, 'token') || Object.hasOwn(status, 'tokens')) {
      const tokens = status.tokens ?? (status.token ? [status.token] : []);
      const previous = previewTokens;
      previewTokens = tokens.length ? new Map(tokens.map(token => [token.id, token])) : null;
      if (boardLayout) {
        if (state.fog.enabled) {
          // Moving into shadow can add or remove visible tokens and turns.
          mapScene.previewFog(state, boardLayout, previewTokens);
          renderMapTokens(boardLayout.zoom);
        } else {
          // A drag without fog only changes coordinates. Restore cancelled previews too.
          if (previous) for (const id of previous.keys()) {
            if (previewTokens?.has(id)) continue;
            const node = playerDragTargets.get(id), saved = state.tokens.find(t => t.combatantId === id);
            if (node && saved) positionToken(node, state.map, saved.col, saved.row, boardLayout.zoom);
          }
          for (const { id, col, row } of tokens) {
            const node = playerDragTargets.get(id);
            if (node) positionToken(node, state.map, col, row, boardLayout.zoom);
          }
        }
        paintPlayerMap();
      }
    } else paintPlayerMap();
    if (status.ping) showMapPing(status.ping);
  }
  else toast(status.text);
});
function beginResize(e, kind, panel) {
  if (e.button !== 0) return;
  if (detachedPanel) {
    e.preventDefault(); const target = e.currentTarget;
    const startX = e.screenX, startY = e.screenY, width = window.outerWidth, height = window.outerHeight;
    let latest = { width, height, screenX: startX, screenY: startY };
    target.setPointerCapture(e.pointerId);
    const move = event => { latest = { width: width + event.screenX - startX, height: height + event.screenY - startY, screenX: event.screenX, screenY: event.screenY }; api.resizeWindow(latest); };
    const finish = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', finish); target.removeEventListener('pointercancel', finish); api.resizeWindow({ ...latest, snap: Math.abs(latest.screenX - startX) + Math.abs(latest.screenY - startY) > 20 }); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', finish); target.addEventListener('pointercancel', finish); return;
  }
  if (expanded) return;
  e.preventDefault(); const target = e.currentTarget, work = $('workspace'), bounds = work.getBoundingClientRect();
  const mode = workspaceMode(), { left, middle, top } = workspaceSizes();
  const initial = { left, middle, top };
  const centerPanel = mode === 'preparation' ? 'characters' : 'map';
  const topRight = mode === 'preparation' ? 'map' : 'characters';
  let next = { ...initial }, lastX = e.clientX, lastY = e.clientY;
  work.classList.add('dragging'); target.setPointerCapture(e.pointerId);
  const move = event => {
    lastX = event.clientX; lastY = event.clientY;
    const x = (event.clientX - bounds.left) / bounds.width * 100, y = (event.clientY - bounds.top) / bounds.height * 100;
    if (kind === 'left' || (kind === 'corner' && ['combat', 'music'].includes(panel))) next.left = Math.max(18, Math.min(45, x));
    if (kind === 'middle' || (kind === 'corner' && ['characters', 'map', 'info'].includes(panel))) {
      const width = panel === centerPanel || kind === 'middle' ? x - next.left : initial.middle + (event.clientX - e.clientX) / bounds.width * 100;
      next.middle = Math.max(18, Math.min(82 - next.left, width));
    }
    if (kind === 'top' || (kind === 'corner' && ['combat', topRight].includes(panel))) next.top = Math.max(25, Math.min(75, y));
    work.style.setProperty('--left', next.left + '%'); work.style.setProperty('--middle', next.middle + '%'); work.style.setProperty('--top', next.top + '%'); syncRemoteBounds();
  };
  const finish = () => {
    target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', finish); target.removeEventListener('pointercancel', cancel);
    work.classList.remove('dragging');
    if (kind === 'corner' && lastX > bounds.right - 45 && lastY > bounds.bottom - 45) { renderLayout(); expandPanel(panel); }
    else dispatch('layout:settings', { ...next, mode });
  };
  const cancel = () => { next = initial; finish(); };
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', finish); target.addEventListener('pointercancel', cancel);
}
document.querySelectorAll('[data-split]').forEach(el => el.addEventListener('pointerdown', e => beginResize(e, el.dataset.split)));
document.querySelectorAll('.resize-grip').forEach(el => el.addEventListener('pointerdown', e => beginResize(e, 'corner', el.closest('[data-panel]').dataset.panel)));
new ResizeObserver(syncRemoteBounds).observe($('workspace'));
window.addEventListener('resize', syncRemoteBounds);
let windowSnapshot;
function readWindowState(value) {
  const previous = windowSnapshot;
  const changingCampaign = !!campaignId && campaignId !== value.campaignId;
  const switched = changingCampaign || state?.activeMapId !== value.state.activeMapId;
  const rotated = !switched && !isPlayerMap && (state?.map.rotation ?? 0) !== (value.state.map.rotation ?? 0);
  if (switched && $('player-dialog').open) closeDialog($('player-dialog'));
  if (switched) {
    mapWorkbench?.setMarksHidden(false);
    mapTools?.close();
    mapTemplates.select(null);
    tokenSelection?.close();
    for (const id of ['grid-dialog', 'map-portal-editor', 'map-portal-travel', 'token-actions-dialog', 'token-group-dialog', 'map-template-dialog', 'map-light-dialog', 'remove-map-pin-dialog']) {
      if ($(id).open) closeDialog($(id));
    }
  }
  if (switched || state?.activeBattleId !== value.state.activeBattleId) setPlacement(null);
  if (switched) selectTokens([]);
  if (switched || rotated) {
    cancelTokenDrag?.();
    cancelAnimationFrame(pendingMapFrame);
    pendingMapFrame = 0;
    previewTokens = null;
    mapCamera = value.mapCamera;
    restoreMapCamera = true;
    if (!isPlayerMap) masterAutoFit = rotated && expanded !== 'map';
    $('map-world').querySelector('.map-ping')?.remove();
  }
  if (changingCampaign && !isPlayerMap) {
    for (const dialog of document.querySelectorAll('dialog[open]:not(#campaign-dialog)')) closeDialog(dialog);
    selectedImage = previewImage = null;
    currentFolder = 'Общее';
    for (const kind of ['gallery', 'track']) {
      const field = $(kind + '-search');
      field.value = '';
      field.hidden = true;
      $('toggle-' + kind + '-search').setAttribute('aria-expanded', 'false');
    }
    $('audio').pause();
    cancelMusicFade?.();
    delete $('audio').dataset.source;
    combatBattle = null;
  }
  state = value.state;
  if ($('player-dialog').open) $('player-rotation').value = state.map.playerRotation ?? '';
  campaignId = value.campaignId;
  if (!detachedPanel) mapScene.syncSound(state, campaignId);
  campaignChoices = value.campaigns;
  canUndoMap = value.canUndoMap;
  canRedoMap = value.canRedoMap;
  playerBlackout = value.playerBlackout;
  if (!previous || previous.playerBlackout !== playerBlackout) {
    $('player-blackout').hidden = !playerBlackout;
    $('player-settings').setAttribute('aria-pressed', String(playerBlackout));
  }
  if (isPreview && (!previous || previous.playerFrame !== value.playerFrame)) {
    previewFrameInfo = value.playerFrame;
    resizePreview();
  }
  detached = value.detached;
  presentation = value.presentation;
  syncPlayerMapStatus();
  recentImages = value.recentImages;
  windowSnapshot = value;
}
const pendingState = [];
function applyWindowPatch(patch) {
  const campaignChanged = Object.hasOwn(patch, 'campaignId') && campaignId !== patch.campaignId;
  const before = state, next = campaignChanged ? patch.state : StatePatch.decode(patch.state, before);
  const updated = (...keys) => campaignChanged || keys.some(key => Object.hasOwn(patch.state, key));
  const metadata = (...keys) => campaignChanged || keys.some(key => Object.hasOwn(patch, key));
  readWindowState({ ...windowSnapshot, ...patch, state: next });
  if (cancelEventCells && (campaignChanged || before.activeMapId !== next.activeMapId || before.activeBattleId !== next.activeBattleId)) cancelEventCells();
  const layoutChanged = updated('layout') || metadata('detached');
  if (!detachedPanel && metadata('detached') && detached.includes('music')) reportMusicPosition();
  const tokensChanged = updated('tokens', 'mapCombatants', 'turn', 'nextTurn') || isPlayerMap && updated('order', 'round');
  let mapChanged = updated('activeMapId', 'map', 'terrain', 'drawings', 'templates', 'fog', 'visionOrigins', 'notePins', 'rules', 'zones') ||
    metadata('detached', 'playerFrame') || (!isPlayerMap && next.story.notes !== before.story.notes && next.notePins.length);
  if (!mapChanged && tokensChanged && boardLayout?.mode === 'follow' &&
      (next.tokens !== before.tokens || next.mapCombatants.some((actor, index) => actor.tokenSize !== before.mapCombatants[index]?.tokenSize))) {
    const { width, height } = mapWorldSize(mapImageSize(), 'follow');
    mapChanged = width * boardLayout.zoom !== boardLayout.width || height * boardLayout.zoom !== boardLayout.height;
  }
  if (!mapChanged && tokensChanged && boardLayout) {
    const visionChanged = next.fog.enabled &&
      (next.tokens !== before.tokens || next.mapCombatants.some((actor, index) => actor.visionFeet !== before.mapCombatants[index]?.visionFeet ||
        actor.tokenSize !== before.mapCombatants[index]?.tokenSize));
    if (visionChanged) {
      mapScene.previewFog(next, boardLayout, previewTokens);
    }
    if (!moveMasterTokens(before)) {
      renderMapTokens(boardLayout.zoom);
      syncMapTokenControls();
    }
    if (isPlayerMap && previewTokens) paintPlayerMap();
  }
  if (metadata('canUndoMap')) $('undo-map').disabled = !canUndoMap;
  if (metadata('canRedoMap')) $('redo-map').disabled = !canRedoMap;
  if (isPlayerMap) {
    if (mapChanged) renderMap();
    if (metadata('presentation')) renderPresentation();
    return;
  }
  if (layoutChanged) renderLayout();
  if (updated('sites')) renderCampaignSites();
  campaignTools.render(campaignChanged ? null : before);
  const slotsChanged = updated('battleChoices', 'mapChoices', 'activeBattleId', 'activeMapId', 'floorChoices');
  if (slotsChanged) renderSlots();
  const placementChanged = next.tokens !== before.tokens &&
    (next.tokens.length !== before.tokens.length || next.tokens.some((token, index) => token.combatantId !== before.tokens[index].combatantId));
  if (updated('combatants', 'activeBattleId', 'order', 'manualOrder', 'round', 'turn', 'acted', 'history') || placementChanged) renderCombat();
  if (mapChanged) renderMap();
  if (before.activeMapId !== next.activeMapId && !detachedPanel) animateSceneChange();
  if (updated('music')) renderMusic();
  if (metadata('presentation')) renderPresentation();
  if (updated('bookmarks') && $('bookmarks-dialog').open) renderBookmarks();
  if (updated('library') && $('library-dialog').open) renderLibrary();
  if ((updated('gallery') || metadata('recentImages', 'presentation')) && charactersTab === 'gallery') renderGallery();
  if (updated('story') && charactersTab === 'notes') storyBoard.render();
  if (referenceTablesOpen && updated('rules', 'customTables')) tableTools.render();
  if (!detachedPanel) {
    if (before.layout.mode !== next.layout.mode || updated('scenes') || metadata('campaigns', 'detached')) sessionTools.render();
    else if (updated('gallery', 'battlePortraits')) sessionTools.renderPresentationQueue();
  }
  if (layoutChanged || slotsChanged) requestAnimationFrame(syncRemoteBounds);
}
let initialized = false;
api.onState(value => initialized ? applyWindowPatch(value) : pendingState.push(value));
(async () => {
  const initial = await api.init();
  readWindowState(initial);
  if (!detachedPanel) populateThemePicker();
  renderTheme(initial.theme);
  renderMainFullscreen(initial.mainFullscreen);
  if (initial.mac) {
    document.querySelectorAll('[data-paste-shortcut]').forEach(label => { label.textContent = '⌘V'; });
  }
  if (!isPlayerMap) {
    updateUI(initial.updateStatus);
    updateMusicStatus(initial.musicStatus);
    syncDesktopSettings(initial.desktop);
    combatRoles = initial.combatRoles;
    conditionDefinitions = initial.conditionDefinitions;
    mapWorkbench?.addSounds(initial.zoneSounds);
    reference = initial.reference;
    updateShortcuts(initial.shortcuts);
    soundTools?.apply(initial.soundPreferences);
    soundTools?.setActive(initial.activePads, initial.soundpadPlaying);
    musicPosition = initial.musicPosition;
    $('combatant-role').replaceChildren(...Object.entries(combatRoles).map(([id, label]) => new Option(label, id)));
    $('combat-role-filter').append(...Object.entries(combatRoles).map(([id, label]) => new Option(label, id)));
  }
  playerBlackout = initial.playerBlackout;
  $('version').textContent = `v${initial.version}`;
  if (detachedPanel) {
    document.body.classList.add('detached');
    document.querySelectorAll('[data-panel]').forEach(panel => { panel.hidden = panel.dataset.panel !== detachedPanel; });
    const dock = document.querySelector(`[data-detach="${detachedPanel}"]`);
    dock.dataset.pixelIcon = 'dock';
    dock.title = 'Вернуть в ширму';
    dock.setAttribute('aria-label', dock.title);
    const title = document.querySelector(`[data-panel="${detachedPanel}"] h1`)?.textContent ?? 'Листы персонажей';
    document.title = title + ' · Адвентурикон';
    if (isPlayerMap) {
      document.body.classList.add('player-map');
      if (isLanPlayer) document.body.classList.add('player-fullscreen', 'lan-player');
      if (isPreview) document.body.classList.add('preview-screen');
      document.querySelector('.map h1').textContent = 'Карта игроков';
      document.title = isPreview ? 'Предпросмотр экрана игроков' : 'Карта игроков · Адвентурикон';
      viewport.inert = true;
      $('rotate-player-left').hidden = $('rotate-player-right').hidden = isPreview;
      $('player-blackout').hidden = !playerBlackout;
      resizePreview();
    }
  }
  renderAll();
  if (!isPlayerMap) campaignTools.render();
  initialized = true;
  for (const patch of pendingState.splice(0)) applyWindowPatch(patch);
  if (!isPlayerMap) renderCampaignSites();
  queueMapCamera();
  if (!detachedPanel) {
    openBookPage = initAdventureBook();
    initBattlemaps();
    const needsProfile = initial.systemSetup && !state.systemChosen;
    const showWelcome = ambience.start({ openDialog, closeDialog, showAtStart: initial.welcomeAtStart && !needsProfile, showTip: toast });
    if (needsProfile) systemEditor.open(() => { if (initial.welcomeAtStart) showWelcome(); });
  }
  const now = new Date(), month = now.getMonth(), day = now.getDate();
  $('holiday-lights').hidden = !!detachedPanel || !(month === 11 || month === 10 && day >= 20 || month === 0 && day <= 14);
})();
