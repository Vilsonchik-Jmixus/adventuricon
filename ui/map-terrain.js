// Read the same defaults and safe values in the renderer and the campaign reducer.
const MapLighting = (() => {
  const defaults = { color: '#ffd38b', intensity: 55, animation: 'steady' };
  const animations = ['steady', 'fire', 'pulse', 'shimmer'];
  function style(source, fallback = defaults) {
    return {
      color: typeof source.color === 'string' && /^#[\da-f]{6}$/i.test(source.color) ? source.color.toLowerCase() : fallback.color,
      animation: animations.includes(source.animation) ? source.animation : fallback.animation,
      intensity: Number.isFinite(source.intensity) ? Math.min(100, Math.max(1, Math.round(source.intensity))) : fallback.intensity,
    };
  }
  return { defaults, style };
})();
if (typeof module !== 'undefined') module.exports = MapLighting;

function createMapTerrain({ getState, getLayout, getPoint, dispatch, redraw, expand, isExpanded, readOnly, editItem, editPortal, assetURL, toast,
  openDialog, closeDialog, context }) {
  const get = id => document.getElementById(id);
  const view = get('map-viewport'), toolbar = get('terrain-toolbar');
  const overlay = get('terrain-preview'), fogLayer = get('map-fog');
  const exploredLayer = document.createElement('canvas');
  const ink = get('map-drawings'), strokes = get('map-strokes'), previewStroke = get('map-draft-stroke');
  const tools = toolbar.querySelectorAll('[data-terrain-tool]');
  let editing = false, tool = 'select', selected = null, draft = null, acceptedMap, acceptedCampaign;
  let fogKey, exploredKey = '', exploredCells, visible = new Set(), cancelDrawing;
  let lastDrawings, lastTerrain, lastLightGrid, lastLightWalls, inkViewBox;
  const lightNodes = new Map();
  let lightBrush = MapLighting.defaults, lightEdit;
  let wallTerrain, walls, itemsKey = [], doorsKey = [], lastActors, visionActors;
  let sightCache = new Map(), sightCacheWalls, sightCacheMap;
  const terrainColors = { wall: '#e99c75', window: '#8ed0ea' };
  const sounds = readOnly ? null : createMapAudio({ getState, getPoint, assetURL, toast, context, openDialog, closeDialog, dispatch,
    soundTool: () => editing && tool === 'sound', selectSoundTool: () => toolbar.querySelector('[data-terrain-tool="sound"]').click() });
  const labels = {
    select: 'Выбери объект · ПКМ по центру света — настройки',
    wall: 'Проведи стену между двумя точками · Shift без привязки',
    door: 'Проведи дверь в проёме · Shift без привязки',
    window: 'Проведи окно в проёме · обзор в пределах одной клетки',
    light: 'Потяни от центра для радиуса · ПКМ по центру для настройки',
    sound: 'Потяни для радиуса · ПКМ по ноте — настройки · Ctrl+V — MP3 или YouTube',
    pen: 'Веди мышью по карте, чтобы рисовать',
    eraser: 'Щёлкни по линии или по центру источника света',
  };

  function penPath(points) {
    const line = points.map(({ x, y }) => `${x} ${y}`).join(' L ');
    return `M ${line}${points.length === 1 ? ' h .1' : ''}`;
  }

  function renderDrawings(drawings, layout) {
    const viewBox = `0 0 ${layout.width / layout.zoom} ${layout.height / layout.zoom}`;
    if (inkViewBox !== viewBox) {
      inkViewBox = viewBox;
      ink.setAttribute('viewBox', viewBox);
    }
    if (lastDrawings === drawings) return;
    lastDrawings = drawings;
    const svg = 'http://www.w3.org/2000/svg';
    const previous = new Map([...strokes.children].map(node => [node.dataset.stroke, node]));
    let cursor = strokes.firstElementChild;
    for (const stroke of drawings) {
      const kept = previous.get(stroke.id);
      if (kept) {
        previous.delete(stroke.id);
        if (kept === cursor) cursor = cursor.nextElementSibling;
        else strokes.insertBefore(kept, cursor);
        continue;
      }
      const group = document.createElementNS(svg, 'g');
      group.dataset.stroke = stroke.id;
      const line = document.createElementNS(svg, 'path');
      line.setAttribute('d', penPath(stroke.points));
      line.setAttribute('stroke', stroke.color);
      line.setAttribute('stroke-width', stroke.width);
      group.append(line);
      if (!readOnly) {
        const hit = line.cloneNode();
        hit.setAttribute('class', 'map-stroke-hit');
        hit.setAttribute('stroke', 'transparent');
        hit.setAttribute('stroke-width', Math.max(stroke.width, 14));
        hit.dataset.mapStroke = stroke.id;
        group.append(hit);
      }
      strokes.insertBefore(group, cursor);
    }
    for (const node of previous.values()) node.remove();
  }

  function prepareCanvas(canvas, width, height, clear = true) {
    const scale = Math.min(1, 1800 / Math.max(width, height));
    const w = Math.max(1, Math.ceil(width * scale)), h = Math.max(1, Math.ceil(height * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
    if (clear) ctx.clearRect(0, 0, width, height);
    return ctx;
  }

  function paintLight(node, { color, animation, intensity }) {
    node.style.setProperty('--light-color', color);
    node.style.setProperty('--light-edge', color === MapLighting.defaults.color ? '#ee9633' : color);
    node.style.setProperty('--light-intensity', intensity / 100);
    node.dataset.animation = animation;
  }

  function renderLights(terrain, walls, zoom, grid) {
    const layer = get('map-lights');
    if (layer.style.getPropertyValue('--terrain-zoom') !== String(zoom)) layer.style.setProperty('--terrain-zoom', zoom);
    if (lastTerrain === terrain && lastLightGrid === grid) return;
    const wallsChanged = lastLightWalls !== walls || walls.length > 0 && lastLightGrid !== grid;
    lastTerrain = terrain;
    lastLightGrid = grid;
    lastLightWalls = walls;
    // Keep clips and animation phases when a different source or a map item changes.
    const sources = terrain.filter(item => item.kind === 'light');
    const ids = new Set(sources.map(item => item.id));
    for (const [id, { node }] of lightNodes) {
      if (ids.has(id)) continue;
      node.remove();
      lightNodes.delete(id);
    }
    let cursor = layer.firstElementChild;
    for (const source of sources) {
      const { id, a, radius } = source;
      const previous = lightNodes.get(id);
      const node = previous?.node ?? document.createElement('span');
      if (!previous) {
        node.className = 'scene-light light-glow';
        node.style.setProperty('--light-delay', `-${(parseInt(id, 16) % 3100) || 0}ms`);
      }
      if (node === cursor) cursor = cursor.nextElementSibling;
      else layer.insertBefore(node, cursor);
      if (previous?.source !== source) paintLight(node, MapLighting.style(source));
      if (!previous || wallsChanged || previous.source.radius !== radius || previous.source.a.x !== a.x || previous.source.a.y !== a.y) {
        node.style.setProperty('--light-left', (a.x - radius) + 'px');
        node.style.setProperty('--light-top', (a.y - radius) + 'px');
        node.style.setProperty('--light-size', (radius * 2) + 'px');
        const points = MapGeometry.lightPolygon(a, radius, walls, grid).map(point =>
          `${(50 + (point.x - a.x) / radius * 50).toFixed(2)}% ${(50 + (point.y - a.y) / radius * 50).toFixed(2)}%`);
        node.style.clipPath = `polygon(${points.join(',')})`;
      }
      lightNodes.set(id, { source, node });
    }
  }

  function renderEditor(terrain = getState().terrain) {
    overlay.hidden = !editing;
    if (!editing || !getLayout()) return;
    const { width, height, zoom } = getLayout();
    const ctx = prepareCanvas(overlay, width / zoom, height / zoom);
    const unit = Math.max(1, Math.min(width / zoom, height / zoom) / 550);
    for (const item of draft ? [...terrain, draft] : terrain) {
      if (item.kind === 'sound') {
        if (item === draft || !draft && (tool === 'sound' || item.id === selected)) {
          sounds?.draw(ctx, item, unit, wallsFor(terrain), item === draft || item.id === selected);
        }
        continue;
      }
      const accent = item === draft || item.id === selected;
      const color = item.kind === 'light' ? MapLighting.style(item).color : terrainColors[item.kind];
      ctx.strokeStyle = accent ? '#fff0b8' : color ?? (item.open ? '#add19a' : '#ffd18e');
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = unit * (accent ? 3 : 2);
      ctx.setLineDash(item.kind === 'window' || item.kind === 'door' && item.open ? [unit * 5, unit * 4] : []);
      ctx.beginPath();
      if (item.kind === 'item' || item.kind === 'portal') ctx.arc(item.a.x, item.a.y, unit * 5, 0, Math.PI * 2);
      else if (item.kind === 'light') ctx.arc(item.a.x, item.a.y, Math.max(1, item.radius), 0, Math.PI * 2);
      else { ctx.moveTo(item.a.x, item.a.y); ctx.lineTo(item.b.x, item.b.y); }
      ctx.stroke();
      if (item.kind === 'light') {
        ctx.beginPath();
        ctx.arc(item.a.x, item.a.y, unit * 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#211b17';
        ctx.lineWidth = unit * 1.5;
        ctx.stroke();
        continue;
      }
      for (const end of [item.a, item.b].filter(Boolean)) {
        ctx.fillRect(end.x - 2 * unit, end.y - 2 * unit, 4 * unit, 4 * unit);
      }
    }
  }

  function renderExploredFog(state, width, height) {
    const { grid, offsetX, offsetY } = state.map;
    const key = [state.activeMapId, MapGeometry.gridGeometry(state.map), width, height].join(':');
    if (exploredKey === key && exploredCells === state.fog.explored) return;
    exploredKey = key;
    exploredCells = state.fog.explored;
    fogKey = null;
    const ctx = prepareCanvas(exploredLayer, width, height);
    ctx.fillStyle = '#100d0d';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#ffffff55';
    ctx.beginPath();
    for (const cell of exploredCells) {
      const comma = cell.indexOf(',');
      if (comma < 0) continue;
      const col = Number(cell.slice(0, comma)), row = Number(cell.slice(comma + 1));
      if (MapGeometry.isHex(state.map)) {
        const center = MapGeometry.cellCenter(state.map, col, row);
        if (center.x + grid < 0 || center.x - grid > width || center.y + grid < 0 || center.y - grid > height) continue;
        const [first, ...corners] = MapGeometry.hexCorners(state.map, center);
        ctx.moveTo(first.x, first.y);
        for (const point of corners) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        continue;
      }
      const y = row * grid + offsetY;
      if (y >= height || y + grid <= 0) continue;
      const x = col * grid + offsetX;
      if (x < width && x + grid > 0) ctx.rect(x, y, grid, grid);
    }
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  function renderFog(state, walls, preview, width, height) {
    fogLayer.hidden = !state.fog.enabled;
    if (fogLayer.hidden) { fogKey = null; visible.clear(); return; }
    const visionIds = new Set(state.visionOrigins);
    if (lastActors !== state.mapCombatants) {
      lastActors = state.mapCombatants;
      visionActors = new Map(lastActors.map(actor => [actor.id, actor]));
    }
    const origins = state.tokens.filter(token => visionIds.has(token.combatantId)).map(token => {
      const id = token.combatantId, actor = visionActors.get(id);
      const { col, row } = preview?.get(id) ?? token;
      return { id, col, row, size: TokenStyle.size(actor?.tokenSize), range: TokenStyle.vision(token.visionFeet ?? actor?.visionFeet) / 5 };
    });
    const { grid } = state.map;
    const geometry = `${state.activeMapId}:${MapGeometry.gridGeometry(state.map)}`;
    if (sightCacheWalls !== walls || sightCacheMap !== geometry) {
      sightCache = new Map();
      sightCacheWalls = walls;
      sightCacheMap = geometry;
    }
    renderExploredFog(state, width, height);
    const sameOrigin = (a, b) => a?.id === b.id && a.col === b.col && a.row === b.row && a.size === b.size && a.range === b.range;
    if (fogKey?.walls === walls && fogKey.geometry === geometry && fogKey.origins.length === origins.length &&
        fogKey.origins.every((origin, index) => sameOrigin(origin, origins[index]))) return;
    const previous = fogKey;
    fogKey = { walls, origins, geometry };
    const updatedSight = new Map();
    visible.clear();
    for (const token of origins) {
      const cached = sightCache.get(token.id);
      let sight = cached;
      if (!sameOrigin(cached?.token, token)) {
        const center = MapGeometry.tokenCenter(state.map, token), radius = grid * token.range;
        sight = { token, center, radius, cells: readOnly ? MapGeometry.visibleCells(state.map, [token], walls) : null,
          outline: MapGeometry.lightPolygon(center, radius, walls, grid) };
      }
      updatedSight.set(token.id, sight);
      if (sight.cells) for (const cell of sight.cells) visible.add(cell);
    }
    let area = { left: 0, top: 0, right: width, bottom: height };
    if (previous?.walls === walls && previous.geometry === geometry) {
      const affected = [
        ...[...sightCache.values()].filter(sight => updatedSight.get(sight.token.id) !== sight),
        ...[...updatedSight.values()].filter(sight => sightCache.get(sight.token.id) !== sight)
      ];
      // Include a few canvas pixels around antialiased polygon edges.
      const pad = 3 * Math.max(1, Math.max(width, height) / 1800);
      if (affected.length) area = {
        left: Math.max(0, Math.min(...affected.map(({ center, radius }) => center.x - radius - pad))),
        top: Math.max(0, Math.min(...affected.map(({ center, radius }) => center.y - radius - pad))),
        right: Math.min(width, Math.max(...affected.map(({ center, radius }) => center.x + radius + pad))),
        bottom: Math.min(height, Math.max(...affected.map(({ center, radius }) => center.y + radius + pad))),
      };
    }
    sightCache = updatedSight;
    if (area.right <= area.left || area.bottom <= area.top) return;
    const ctx = prepareCanvas(fogLayer, width, height, false);
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.left, area.top, area.right - area.left, area.bottom - area.top);
    ctx.clip();
    ctx.clearRect(area.left, area.top, area.right - area.left, area.bottom - area.top);
    ctx.drawImage(exploredLayer, 0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#fff';
    for (const sight of updatedSight.values()) {
      const { center, radius, outline } = sight;
      if (center.x + radius < area.left || center.x - radius > area.right ||
          center.y + radius < area.top || center.y - radius > area.bottom || !outline.length) continue;
      ctx.beginPath();
      ctx.moveTo(outline[0].x, outline[0].y);
      for (const { x, y } of outline.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function syncEditor(terrain) {
    const item = terrain.find(object => object.id === selected);
    toolbar.hidden = !editing;
    view.classList.toggle('terrain-editing', editing);
    view.classList.toggle('erasing-map', editing && tool === 'eraser');
    get('map-pen-options').hidden = !editing || tool !== 'pen';
    get('map-eraser-kind').hidden = !editing || tool !== 'eraser';
    get('edit-terrain').setAttribute('aria-pressed', String(editing));
    get('terrain-hint').textContent = labels[tool];
    get('terrain-remove').hidden = !item;
    get('edit-map-item').hidden = item?.kind !== 'item';
    get('edit-map-light').hidden = item?.kind !== 'light' && tool !== 'light';
    get('edit-map-light').textContent = item?.kind === 'light' ? 'Изменить свет' : 'Настроить свет';
    get('edit-map-sound').hidden = item?.kind !== 'sound' && tool !== 'sound';
    get('edit-map-sound').textContent = item?.kind === 'sound' ? 'Изменить звук' : 'Настроить звук';
    get('edit-map-portal').hidden = item?.kind !== 'portal';
    get('terrain-door').hidden = item?.kind !== 'door';
    get('terrain-door').textContent = item?.open ? 'Закрыть дверь' : 'Открыть дверь';
    tools.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.terrainTool === tool)));
  }

  function render(state, layout, preview, campaign) {
    const terrain = state.terrain;
    const walls = wallsFor(terrain);
    if (acceptedMap !== state.activeMapId || acceptedCampaign !== campaign) {
      cancelDrawing?.();
      acceptedMap = state.activeMapId;
      acceptedCampaign = campaign;
      lastDrawings = null;
      strokes.replaceChildren();
      itemsKey = [];
      lightBrush = MapLighting.defaults;
      selected = draft = null;
    }
    if (editing && !isExpanded()) {
      cancelDrawing?.();
      editing = false;
      selected = draft = null;
    }
    get('edit-terrain').hidden = readOnly;
    get('toggle-fog').hidden = readOnly;
    get('fog-reset').hidden = readOnly;
    get('toggle-fog').setAttribute('aria-pressed', String(state.fog.enabled));
    get('toggle-fog').title = state.fog.enabled ? 'Рассеять туман · F на карте' : 'Наложить туман · F на карте';
    get('fog-reset').disabled = !state.fog.explored.length;
    syncEditor(terrain);
    renderLights(terrain, walls, layout.zoom, state.map.grid);
    renderDrawings(state.drawings, layout);
    renderEditor(terrain);
    renderFog(state, walls, preview, layout.width / layout.zoom, layout.height / layout.zoom);
    renderItems(state, layout);
    renderDoors(terrain, layout);
    sounds?.position(layout.zoom, editing, tool);
  }

  function renderItems(state, layout) {
    const visibility = readOnly && !fogLayer.hidden ? visible : null;
    const { terrain } = state;
    const items = terrain.filter(item => {
      if (item.kind !== 'item') return false;
      const { col, row } = MapGeometry.cellAt(state.map, item.a.x, item.a.y, false);
      return !visibility || visibility.has(`${col},${row}`);
    });
    const key = [layout.zoom, ...items];
    if (key.length === itemsKey.length && key.every((value, index) => value === itemsKey[index])) return;
    itemsKey = key;
    get('map-items').replaceChildren(...items.map(item => {
      const marker = document.createElement('div'), icon = document.createElement('span'), name = document.createElement('span');
      marker.className = 'scene-item';
      marker.style.left = item.a.x * layout.zoom + 'px';
      marker.style.top = item.a.y * layout.zoom + 'px';
      icon.className = 'scene-item-icon';
      name.className = 'scene-item-name';
      name.textContent = item.name;
      if (item.image) {
        const image = document.createElement('img');
        image.src = assetURL(item.image);
        image.alt = '';
        icon.append(image);
      } else icon.dataset.pixelIcon = 'bag';
      marker.append(icon, name);
      return marker;
    }));
  }

  function renderDoors(terrain, layout) {
    const layer = get('map-doors');
    const focusedDoor = document.activeElement?.dataset.doorId;
    const doors = readOnly || editing ? [] : terrain.filter(item => item.kind === 'door');
    const key = [layout.zoom, ...doors];
    if (key.length === doorsKey.length && key.every((value, index) => value === doorsKey[index])) return;
    doorsKey = key;
    layer.replaceChildren(...doors.map(door => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.doorId = door.id;
      button.title = door.open ? 'Закрыть дверь' : 'Открыть дверь';
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(door.open));
      button.dataset.pixelIcon = door.open ? 'check' : 'door';
      button.style.left = (door.a.x + door.b.x) / 2 * layout.zoom + 'px';
      button.style.top = (door.a.y + door.b.y) / 2 * layout.zoom + 'px';
      return button;
    }));
    if (focusedDoor) [...layer.children].find(button => button.dataset.doorId === focusedDoor)?.focus({ preventScroll: true });
  }

  function setEditing(value) {
    cancelDrawing?.();
    editing = value;
    tool = 'select';
    selected = draft = null;
    redraw();
  }

  function snap(point, free) {
    const { grid, offsetX, offsetY } = getState().map;
    const { zoom, width, height } = getLayout();
    return {
      x: Math.max(0, Math.min(width / zoom, free ? point.x : Math.round((point.x - offsetX) / grid) * grid + offsetX)),
      y: Math.max(0, Math.min(height / zoom, free ? point.y : Math.round((point.y - offsetY) / grid) * grid + offsetY)),
    };
  }

  function nearestTerrain(terrain, point, threshold) {
    let nearest, distance = threshold;
    for (const item of terrain) {
      const current = MapGeometry.distanceToSegment(point, item.a, item.b ?? item.a);
      if (current <= distance) { nearest = item; distance = current; }
    }
    return nearest;
  }

  function pointerDown(event, context) {
    if (!editing || event.button !== 0) return false;
    event.preventDefault();
    view.focus({ preventScroll: true });
    const point = getPoint(event), state = getState();
    const threshold = Math.max(5, Math.min(22, state.map.grid / 4));
    if (tool === 'eraser') {
      const kind = get('map-eraser-kind').value;
      if (kind === 'all' || kind === 'stroke') {
        const id = event.target.closest('[data-map-stroke]')?.dataset.mapStroke;
        if (id) {
          dispatch('map:erase', { id }, context);
          return true;
        }
      }
      const candidates = state.terrain.filter(item => kind === 'all' ? item.kind !== 'item' : item.kind === kind);
      const sound = sounds?.hit(event);
      const target = candidates.find(source => source === sound) ??
        nearestTerrain(candidates, point, threshold);
      if (target) dispatch('terrain:remove', { id: target.id }, context);
      return true;
    }
    if (tool === 'pen') {
      if (cancelDrawing) return true;
      const start = snap(point, true);
      if (point.x !== start.x || point.y !== start.y) return true;
      const points = [start], color = get('map-pen-color').value, width = Number(get('map-pen-width').value);
      const controller = new AbortController(), options = { signal: controller.signal };
      const pointer = event.pointerId;
      cancelDrawing = () => {
        controller.abort();
        previewStroke.removeAttribute('d');
        if (view.hasPointerCapture(pointer)) view.releasePointerCapture(pointer);
        cancelDrawing = null;
      };
      previewStroke.setAttribute('stroke', color);
      previewStroke.setAttribute('stroke-width', width);
      previewStroke.setAttribute('d', penPath(points));
      view.setPointerCapture(pointer);
      const collect = e => {
        const end = snap(getPoint(e), true);
        const last = points.at(-1);
        if (points.length < 2000 && Math.hypot(end.x - last.x, end.y - last.y) >= 1) points.push(end);
        previewStroke.setAttribute('d', penPath(points));
      };
      view.addEventListener('pointermove', e => { if (e.pointerId === pointer) collect(e); }, options);
      view.addEventListener('pointercancel', e => { if (e.pointerId === pointer) cancelDrawing(); }, options);
      view.addEventListener('lostpointercapture', e => { if (e.pointerId === pointer) cancelDrawing(); }, options);
      view.addEventListener('pointerup', e => {
        if (e.pointerId !== pointer) return;
        collect(e);
        cancelDrawing();
        dispatch('map:draw', { points, color, width }, context);
      }, options);
      return true;
    }
    const sound = sounds?.hit(event);
    if (tool === 'select' && !sound) {
      const nearest = lightAt(event) ?? nearestTerrain(state.terrain, point, threshold);
      selected = nearest?.id ?? null;
      syncEditor(state.terrain);
      renderEditor();
      return true;
    }
    if (cancelDrawing) return true;
    const kind = sound ? 'sound' : tool, free = event.shiftKey || kind === 'light' || kind === 'sound';
    const start = sound?.a ?? snap(point, free);
    const make = end => kind === 'light' || kind === 'sound'
      ? { ...(kind === 'light' ? lightBrush : {}), kind, a: start, radius: Math.hypot(end.x - start.x, end.y - start.y) }
      : { kind, a: start, b: end };
    draft = make(start);
    const pointer = event.pointerId;
    const controller = new AbortController(), options = { signal: controller.signal };
    const move = e => {
      if (e.pointerId !== pointer) return;
      if (!editing || getState().activeMapId !== context.expectedMapId) return cancel();
      draft = make(snap(getPoint(e), free));
      renderEditor();
    };
    const cancel = cancelDrawing = () => {
      controller.abort();
      draft = null;
      if (view.hasPointerCapture(pointer)) view.releasePointerCapture(pointer);
      cancelDrawing = null;
      renderEditor();
    };
    view.setPointerCapture(pointer);
    view.addEventListener('pointermove', move, options);
    view.addEventListener('pointercancel', e => { if (e.pointerId === pointer) cancel(); }, options);
    view.addEventListener('lostpointercapture', e => { if (e.pointerId === pointer) cancel(); }, options);
    view.addEventListener('pointerup', e => {
      if (e.pointerId !== pointer) return;
      if (!editing || getState().activeMapId !== context.expectedMapId) return cancel();
      const item = make(snap(getPoint(e), free));
      cancel();
      if (kind === 'sound') {
        if (sound) {
          selected = sound.id;
          syncEditor(state.terrain);
          renderEditor();
          if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 4) sounds.toggle(sound.id);
          else dispatch('terrain:edit-sound', { id: sound.id, radius: Math.round(item.radius) }, context);
        } else sounds.place(item);
        return;
      }
      if (kind === 'light') {
        if (item.radius < 8) item.radius = lightBrush.radius ?? state.map.grid * 3;
      } else if (Math.hypot(item.a.x - item.b.x, item.a.y - item.b.y) < 2) return;
      dispatch('terrain:add', item, context);
    }, options);
    return true;
  }

  // Hit-test the centre in screen pixels so rotation, stretch and tiny fitted maps work alike.
  function lightAt(event) {
    let nearest, distance = 12;
    for (const { source, node } of lightNodes.values()) {
      const { left, top, width, height } = node.getBoundingClientRect();
      const d = Math.hypot(event.clientX - left - width / 2, event.clientY - top - height / 2);
      if (d <= distance) { nearest = source; distance = d; }
    }
    return nearest;
  }
  const lightForm = get('map-light-form');
  const lightDialog = get('map-light-dialog');
  function readLight() {
    return { color: get('map-light-color').value, animation: get('map-light-animation').value,
      intensity: get('map-light-intensity').valueAsNumber, radius: get('map-light-radius').valueAsNumber };
  }
  function previewLight() {
    const options = readLight();
    get('map-light-percent').value = options.intensity + '%';
    paintLight(get('map-light-preview'), options);
  }
  function openLight(source) {
    if (readOnly || !editing) return;
    lightEdit = { id: source?.id, context: context() };
    const values = source ?? lightBrush;
    const { color, animation, intensity } = MapLighting.style(values);
    get('map-light-color').value = color;
    get('map-light-animation').value = animation;
    get('map-light-intensity').value = intensity;
    lightEdit.radius = values.radius ?? getState().map.grid * 3;
    get('map-light-radius').value = Math.round(lightEdit.radius);
    get('map-light-title').textContent = source ? 'Источник света' : 'Новые источники света';
    get('map-light-hint').textContent = source ? 'Игроки увидят изменения после нажатия «Применить».'
      : 'Эти настройки действуют до смены карты. Щёлкни, чтобы поставить свет с этим радиусом, или протяни мышью, чтобы задать другой.';
    previewLight();
    openDialog('map-light-dialog');
  }
  view.addEventListener('contextmenu', event => {
    if (readOnly || !editing || event.defaultPrevented || cancelDrawing) return;
    const item = lightAt(event);
    if (!item) return;
    event.preventDefault();
    openLight(item);
  });
  get('edit-map-light').onclick = () => openLight(lightNodes.get(selected)?.source);
  get('edit-map-sound').onclick = () => sounds?.open(getState().terrain.find(item => item.id === selected && item.kind === 'sound'));
  lightForm.oninput = previewLight;
  lightForm.onsubmit = async event => {
    event.preventDefault();
    if (readOnly || !lightEdit || !lightDialog.open) return;
    const edit = lightEdit, options = readLight();
    if (edit.id) {
      // Recolouring alone should preserve the exact radius drawn with the mouse.
      if (options.radius === Math.round(edit.radius)) options.radius = edit.radius;
      const result = await dispatch('terrain:edit-light', { id: edit.id, ...options }, edit.context);
      if (!result?.ok || edit !== lightEdit) return;
    } else lightBrush = options;
    closeDialog(lightDialog);
  };
  lightDialog.addEventListener('close', () => {
    if (lightDialog.open) return;
    lightEdit = null;
    get('map-light-preview').dataset.animation = 'steady';
  });

  const toggleFog = () => dispatch('fog:enabled', { enabled: !getState().fog.enabled });
  get('toggle-fog').onclick = toggleFog;
  get('edit-terrain').onclick = async () => {
    if (readOnly) return;
    if (!isExpanded()) await expand();
    setEditing(!editing);
  };
  get('close-terrain').onclick = () => setEditing(false);
  get('terrain-door').onclick = () => dispatch('terrain:door', { id: selected });
  get('map-doors').addEventListener('click', e => {
    const id = e.target.closest('[data-door-id]')?.dataset.doorId;
    if (id && !readOnly) dispatch('terrain:door', { id });
  });
  get('terrain-remove').onclick = () => dispatch('terrain:remove', { id: selected });
  get('create-map-item').onclick = () => editItem();
  get('edit-map-item').onclick = () => editItem(getState().terrain.find(item => item.id === selected));
  get('create-map-portal').onclick = () => editPortal?.();
  get('edit-map-portal').onclick = () => editPortal?.(getState().terrain.find(item => item.id === selected));
  get('fog-reset').onclick = async () => {
    const expectedMapId = getState().activeMapId;
    if (await askConfirmation('Исследованные области снова скроются. Текущий обзор жетонов сохранится.', 'Сбросить туман', 'fog')) {
      dispatch('fog:reset', {}, { expectedMapId });
    }
  };
  tools.forEach(button => {
    button.onclick = () => {
      cancelDrawing?.();
      tool = button.dataset.terrainTool;
      selected = null;
      syncEditor(getState().terrain);
      renderEditor();
    };
  });

  function wallsFor(terrain) {
    if (wallTerrain !== terrain) {
      wallTerrain = terrain;
      const next = MapGeometry.blockingWalls(terrain);
      if (!MapGeometry.sameWalls(walls, next)) walls = next;
    }
    return walls;
  }
  function previewFog(state, layout, preview) {
    renderFog(state, wallsFor(state.terrain), preview, layout.width / layout.zoom, layout.height / layout.zoom);
    if (readOnly) renderItems(state, layout);
  }

  function tokenVisible(token, size) {
    if (fogLayer.hidden) return true;
    const { map } = getState();
    if (MapGeometry.isHex(map) || map.gridType === 'free') {
      const point = MapGeometry.tokenCenter(map, { ...token, size });
      if (size <= 1) {
        const cell = MapGeometry.cellAt(map, point.x, point.y, false);
        return visible.has(`${cell.col},${cell.row}`);
      }
      const radius = map.grid * size / 2;
      const cells = MapGeometry.cellsInBox(map, point.x - radius, point.y - radius, point.x + radius, point.y + radius);
      return cells.some(({ col, row }) => {
        const center = MapGeometry.cellCenter(map, col, row);
        return Math.hypot(center.x - point.x, center.y - point.y) <= radius && visible.has(`${col},${row}`);
      });
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (visible.has(`${token.col + x},${token.row + y}`)) return true;
    }
    return false;
  }
  return { render, pointerDown, toggleFog, previewFog, tokenVisible,
    syncSound: (state, campaign) => sounds?.sync(state, campaign),
    dropSound: event => sounds?.drop(event), pastingSound: () => sounds?.pasting(),
    hideEditor: () => editing && (setEditing(false), true), isEditing: () => editing };
}
