function createMapWorkbench({ viewport, refreshLabels, measurements, getState, getLayout, pointAt, context, dispatch, openDialog, closeDialog, closeTools }) {
  const get = id => document.getElementById(id);
  const bar = document.createElement('div');
  bar.id = 'map-workbench';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Инструменты карты');
  const groups = [
    ['tokens', 'Жетоны', 'people', ['reveal-hidden-enemies']],
    ['measure', 'Измерения', 'ruler', []],
    ['draw', 'Рисование', 'pen', ['edit-terrain']],
    ['scene', 'Сцена', 'scene', ['open-battlemaps', 'import-map', 'paste-map']]
  ];
  const controls = new Map();
  for (const [id, label, icon, items] of groups) {
    const wrapper = document.createElement('div');
    const button = document.createElement('button'), panel = document.createElement('div');
    button.type = 'button';
    button.textContent = label;
    button.dataset.pixelIcon = icon;
    button.dataset.mapGroup = id;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `map-group-${id}`);
    panel.id = `map-group-${id}`;
    panel.className = 'map-workbench-menu';
    panel.setAttribute('popover', 'manual');
    panel.hidden = true;
    for (const item of items) {
      const control = get(item);
      if (!control.textContent.trim()) control.textContent = control.title;
      panel.append(control);
    }
    if (id === 'measure') panel.append(measurements.group);
    wrapper.append(button, panel);
    bar.append(wrapper);
    controls.set(id, { button, panel });
  }
  const zoom = document.querySelector('.map-toolbar .zoom-controls');
  zoom.before(bar);
  let openGroup;
  function closeGroup(restoreFocus = false) {
    if (!openGroup) return false;
    const { button, panel } = controls.get(openGroup);
    openGroup = null;
    panel.hidePopover();
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({ preventScroll: true });
    return true;
  }
  for (const [id, { button, panel }] of controls) {
    button.onclick = () => {
      const current = openGroup;
      closeGroup();
      if (current === id) return;
      openGroup = id;
      panel.hidden = false;
      const anchor = button.getBoundingClientRect();
      const mapBounds = bar.closest('.panel').getBoundingClientRect();
      const left = Math.max(4, mapBounds.left + 4), right = Math.min(innerWidth - 4, mapBounds.right - 4);
      panel.style.maxWidth = `${Math.max(1, right - left)}px`;
      panel.style.minWidth = `${Math.min(anchor.width, Math.max(1, right - left))}px`;
      panel.showPopover();
      const { width, height } = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(left, Math.min(anchor.left, right - width))}px`;
      panel.style.top = `${anchor.bottom + height + 5 <= innerHeight ? anchor.bottom + 4 : Math.max(4, anchor.top - height - 4)}px`;
      button.setAttribute('aria-expanded', 'true');
    };
  }
  bar.addEventListener('click', event => {
    if (event.target.closest('.map-workbench-menu button')) closeGroup();
  });
  document.addEventListener('pointerdown', event => {
    if (openGroup && !bar.contains(event.target) && !event.target.closest('#tutorial-guide')) closeGroup();
  }, true);
  addEventListener('resize', () => closeGroup());

  const form = get('zone-form'), dialog = get('zone-dialog'), fields = form.elements;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'map-zones';
  svg.setAttribute('hidden', '');
  get('map-world').append(svg);
  const hint = document.createElement('div');
  hint.id = 'zone-hint';
  hint.setAttribute('role', 'status');
  hint.hidden = true;
  viewport.parentElement.before(hint);

  let mode, selection, editingContext, shownZones, shownExtent, shownMode, drawnMap, draft, stopDrag;
  const staticActions = [
    ['tokens', 'open-map-roster', 'Заготовки персонажей', 'people', () => get('open-library').click()],
    ['scene', 'toggle-master-marks', 'Скрыть метки мастера', 'eye', () => setMarksHidden(!viewport.classList.contains('without-gm-marks'))],
    ['scene', 'map-pin-note-shortcut', 'Метка заметки', 'pin', () => get('pin-map-note').click()],
    ['scene', 'map-scene-shortcut', 'Подготовленные сцены', 'scene', () => get('open-session-scenes').click()],
    ['scene', 'draw-map-zone', 'Нарисовать зону', 'zone', () => setMode('draw')],
    ['scene', 'edit-map-zones', 'Выбрать зону', 'cursor', () => setMode('select')],
    ['scene', 'map-player-shortcut', 'Экран игроков', 'screen', () => get('player-settings').click()]
  ];
  for (const [group, id, label, icon, handler] of staticActions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.textContent = label;
    button.dataset.pixelIcon = icon;
    button.onclick = handler;
    controls.get(group).panel.append(button);
  }
  const marks = get('toggle-master-marks');
  marks.title = 'Метки заметок, значки переходов и источники звука. Звук и экран игроков останутся без изменений.';
  function setMarksHidden(hidden) {
    if (hidden === viewport.classList.contains('without-gm-marks')) return;
    viewport.classList.toggle('without-gm-marks', hidden);
    marks.textContent = hidden ? 'Показать метки мастера' : 'Скрыть метки мастера';
    const { button } = controls.get('scene');
    button.dataset.pixelIcon = hidden ? 'eye' : 'scene';
    button.title = hidden ? 'Метки мастера скрыты. Открой «Сцена», чтобы вернуть их.' : 'Сцена';
    refreshLabels();
  }
  function setMode(next) {
    stopDrag?.();
    mode = next;
    drawnMap = context();
    hint.hidden = !mode;
    hint.textContent = mode === 'draw' ? 'Потяни от угла к углу, чтобы задать зону. Esc — выход.'
      : mode === 'select' ? 'Нажми на зону, чтобы изменить её. Esc — выход.' : '';
    viewport.classList.toggle('editing-map-zones', !!mode);
    if (mode) {
      closeTools();
      viewport.focus({ preventScroll: true });
    }
    render();
  }
  function closeZone() {
    if (!mode) return false;
    setMode(null);
    return true;
  }
  function rectangle(entry, preview = false) {
    const rect = document.createElementNS(svg.namespaceURI, 'rect');
    for (const key of ['x', 'y', 'width', 'height']) rect.setAttribute(key, entry[key]);
    if (preview) rect.setAttribute('class', 'zone-draft');
    else {
      rect.dataset.zone = entry.id;
      rect.classList.toggle('fired', entry.fired);
      rect.setAttribute('tabindex', '0');
      rect.setAttribute('role', 'button');
      rect.setAttribute('aria-label', entry.title);
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = entry.title;
      rect.append(title);
    }
    return rect;
  }
  function render() {
    if (!getLayout() || !mode) { svg.setAttribute('hidden', ''); return; }
    const now = context();
    if (drawnMap.expectedMapId !== now.expectedMapId || drawnMap.expectedCampaignId !== now.expectedCampaignId) return closeZone();
    const { width, height, zoom } = getLayout();
    const bounds = `0 0 ${width / zoom} ${height / zoom}`;
    svg.removeAttribute('hidden');
    if (shownExtent !== bounds) { shownExtent = bounds; svg.setAttribute('viewBox', bounds); }
    const zones = getState().zones;
    if (zones !== shownZones || mode !== shownMode) {
      shownZones = zones;
      shownMode = mode;
      svg.dataset.mode = mode;
      svg.replaceChildren(...zones.map(zone => rectangle(zone)));
    }
  }
  function openEditor(zone) {
    selection = zone;
    editingContext = drawnMap;
    form.reset();
    fields.title.value = zone.title ?? '';
    fields.message.value = zone.message ?? '';
    fields.cost.value = zone.cost ?? 1;
    fields.once.checked = zone.once !== false;
    fields.sound.value = zone.sound || '';
    fields.doorId.replaceChildren(new Option('Без двери', ''));
    for (const [index, door] of getState().terrain.filter(entry => entry.kind === 'door').entries()) {
      fields.doorId.add(new Option(`Дверь ${index + 1} · ${door.a.x}, ${door.a.y}${door.open ? ' · открыта' : ''}`, door.id));
    }
    fields.doorId.value = [...fields.doorId.options].some(option => option.value === zone.doorId) ? zone.doorId : '';
    get('zone-rearm').hidden = !zone.fired;
    get('zone-remove').hidden = !zone.id;
    openDialog('zone-dialog');
  }
  const select = event => {
    if (mode !== 'select') return;
    const zone = getState().zones.find(entry => entry.id === event.target.dataset.zone);
    if (zone) openEditor(zone);
  };
  svg.onclick = select;
  svg.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(event); } };
  form.onsubmit = async event => {
    event.preventDefault();
    const payload = { ...selection, title: fields.title.value, message: fields.message.value, sound: fields.sound.value, cost: fields.cost.valueAsNumber,
      doorId: fields.doorId.value || null, once: fields.once.checked, rearm: fields.rearm.checked };
    if ((await dispatch('zone:save', payload, editingContext))?.ok) {
      closeDialog(dialog);
      setMode('select');
    }
  };
  get('zone-remove').onclick = async () => {
    if ((await dispatch('zone:remove', { id: selection.id }, editingContext))?.ok) closeDialog(dialog);
  };
  function pointerDown(event) {
    if (!mode) return false;
    if (mode !== 'draw' || stopDrag) return true;
    const { zoom, width, height } = getLayout();
    const point = pointer => {
      const { x, y } = pointAt(pointer.clientX, pointer.clientY);
      return { x: Math.max(0, Math.min(width, x)) / zoom, y: Math.max(0, Math.min(height, y)) / zoom };
    };
    const start = point(event), pointer = event.pointerId;
    const bounds = end => ({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) });
    const abort = new AbortController(), options = { signal: abort.signal };
    event.preventDefault();
    draft = rectangle(bounds(start), true);
    svg.append(draft);
    viewport.setPointerCapture(pointer);
    stopDrag = () => {
      abort.abort();
      draft.remove();
      draft = stopDrag = null;
      if (viewport.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
    };
    viewport.addEventListener('pointermove', e => {
      if (e.pointerId === pointer) for (const [key, value] of Object.entries(bounds(point(e)))) draft.setAttribute(key, value);
    }, options);
    viewport.addEventListener('pointerup', e => {
      if (e.pointerId !== pointer) return;
      const zone = bounds(point(e));
      stopDrag();
      if (zone.width >= 2 && zone.height >= 2) openEditor(zone);
    }, options);
    for (const type of ['pointercancel', 'lostpointercapture']) {
      viewport.addEventListener(type, e => { if (e.pointerId === pointer) stopDrag(); }, options);
    }
    return true;
  }
  function addSounds(entries) {
    for (const [id, label] of entries) fields.sound.add(new Option(label, id));
  }
  return { render, pointerDown, closeZone, closeGroup, addSounds, setMarksHidden };
}
