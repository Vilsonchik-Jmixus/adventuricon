function createStoryBoard({ getStory, dispatch, openDialog, closeDialog, assetURL, imageDraft, pinNote }) {
  const get = id => document.getElementById(id);
  const viewport = get('story-viewport'), world = get('story-world');
  const cards = get('story-cards'), ropes = get('story-ropes'), strokes = get('story-strokes');
  const draftPath = get('story-draft'), message = get('story-instruction');
  const dialog = get('story-dialog');
  const color = get('story-note-color'), icon = get('story-note-icon');
  const colors = {
    '': 'Цвет темы', '#a96f66': 'Терракота', '#b69b5a': 'Старое золото',
    '#729986': 'Шалфей', '#6b9ab2': 'Стальное небо', '#997eb0': 'Сумерки', '#b47e9c': 'Вереск',
  };
  color.replaceChildren(...Object.entries(colors).map(([id, name]) => new Option(name, id)));
  icon.replaceChildren(new Option('Без значка', ''),
    ...Object.entries(RulesProfile.icons).map(([id, name]) => new Option(name, id)));
  let tool = 'move', source = null, gesture, ignoreClick = false;
  let editing, newPosition, lastRender, editingText;
  const renderedNotes = new WeakMap();
  const measuredNotes = new WeakMap();
  let visibleFrame, mountedNotes, cameraFrame = 0;
  let cameraX = 0, cameraY = 0, zoom = 1;
  const zoomSteps = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3];
  const limit = 1000000;

  const cardFor = id => cards.querySelector(`[data-story-note="${CSS.escape(id)}"]`);
  const coordinate = n => Math.max(-limit, Math.min(limit, Math.round(n)));
  function moveCamera(x, y) {
    cameraX = coordinate(x);
    cameraY = coordinate(y);
    world.style.transform = `translate(${-cameraX * zoom}px, ${-cameraY * zoom}px) scale(${zoom})`;
    viewport.style.backgroundSize = `${18 * zoom}px ${18 * zoom}px`;
    viewport.style.backgroundPosition = `${(-cameraX % 18) * zoom}px ${(-cameraY % 18) * zoom}px`;
    if (getStory()?.notes.length >= 70 && !cameraFrame) cameraFrame = requestAnimationFrame(() => {
      cameraFrame = 0;
      render(true);
    });
  }
  function changeZoom(direction, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
    if (gesture) return;
    const next = direction === 0 ? 1 : zoomSteps[zoomSteps.indexOf(zoom) + direction];
    if (!next || next === zoom) return;
    const anchorX = cameraX + x / zoom, anchorY = cameraY + y / zoom;
    zoom = next;
    moveCamera(anchorX - x / zoom, anchorY - y / zoom);
    get('story-zoom-reset').textContent = Math.round(zoom * 100) + '%';
    get('story-zoom-out').disabled = zoom === zoomSteps[0];
    get('story-zoom-in').disabled = zoom === zoomSteps.at(-1);
  }
  const pointAt = event => {
    const bounds = world.getBoundingClientRect();
    return { x: coordinate((event.clientX - bounds.left) / zoom), y: coordinate((event.clientY - bounds.top) / zoom) };
  };
  function pathElement(d, className) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', className);
    return path;
  }
  function drawStroke(points) {
    if (points.length === 1) return `M ${points[0].join(' ')} h .1`;
    return 'M ' + points.map(point => point.join(' ')).join(' L ');
  }
  function cardBounds(card) {
    return { x: card.offsetLeft, y: card.offsetTop, width: card.offsetWidth, height: card.offsetHeight };
  }
  function noteBounds(note) {
    let size = measuredNotes.get(note);
    if (!size) {
      const lines = (note.body ?? '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 23)), 0);
      size = { width: 225, height: Math.max(132, 50 + lines * 20 + (note.images?.length ?? 0) * 145) };
      measuredNotes.set(note, size);
    }
    return { ...size, x: note.x, y: note.y };
  }
  function frameBounds(padding) {
    return { x: cameraX - padding, y: cameraY - padding, width: viewport.clientWidth / zoom + 2 * padding,
      height: viewport.clientHeight / zoom + 2 * padding };
  }
  function intersects(a, b) {
    return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
  }
  function center({ x, y, width, height }) { return { x: x + width / 2, y: y + height / 2 }; }
  function edgeOf(note, target) {
    const origin = center(note), dx = target.x - origin.x, dy = target.y - origin.y;
    if (dx === 0 && dy === 0) return origin;
    const ratio = Math.min(note.width / (2 * Math.abs(dx)), note.height / (2 * Math.abs(dy)));
    return { x: origin.x + dx * ratio, y: origin.y + dy * ratio };
  }
  function ropePath(a, b) {
    const sag = Math.min(28, Math.hypot(a.x - b.x, a.y - b.y) / 7);
    return `M ${a.x} ${a.y} Q ${(a.x + b.x) / 2} ${(a.y + b.y) / 2 + sag} ${b.x} ${b.y}`;
  }
  function drawRopes() {
    const { links, notes } = getStory();
    const nodes = new Map(notes.map(note => [note.id, noteBounds(note)]));
    for (const card of cards.children) {
      const bounds = cardBounds(card), note = renderedNotes.get(card);
      nodes.set(card.dataset.storyNote, bounds);
      if (note && bounds.width && bounds.height) measuredNotes.set(note, { width: bounds.width, height: bounds.height });
    }
    const existing = new Map([...ropes.children].map(path => [path.dataset.linkId, path]));
    const view = frameBounds(280 / zoom);
    for (const link of links) {
      const a = nodes.get(link.from), b = nodes.get(link.to);
      if (!a || !b) continue;
      const first = edgeOf(a, center(b)), second = edgeOf(b, center(a));
      const area = { x: Math.min(first.x, second.x), y: Math.min(first.y, second.y),
        width: Math.abs(first.x - second.x), height: Math.abs(first.y - second.y) + 28 };
      if (notes.length >= 70 && !intersects(view, area)) continue;
      const d = ropePath(first, second);
      let path = existing.get(link.id);
      if (path) {
        existing.delete(link.id);
        if (path.getAttribute('d') !== d) path.setAttribute('d', d);
      } else {
        path = pathElement(d, 'story-rope');
        path.dataset.linkId = link.id;
        ropes.append(path);
      }
    }
    for (const path of existing.values()) path.remove();
  }
  function updateControls() {
    viewport.dataset.tool = tool;
    get('story-pen-options').hidden = tool !== 'pen';
    document.querySelectorAll('[data-story-tool]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.storyTool === tool));
    });
    message.hidden = !source && tool !== 'text';
    message.textContent = source ? 'Выбери вторую карточку. Esc отменяет связь.' :
      tool === 'text' ? 'Нажми на поле, чтобы поставить текст.' : '';
    for (const card of cards.children) card.classList.toggle('connecting', card.dataset.storyNote === source);
  }
  function fillLinks() {
    const { notes, links } = getStory(), list = get('story-links');
    const related = links.filter(link => link.from === editing || link.to === editing);
    list.hidden = !related.length;
    list.replaceChildren(...related.flatMap(link => {
      const other = notes.find(note => note.id === (link.from === editing ? link.to : link.from));
      if (!other) return [];
      const row = document.createElement('div'), name = document.createElement('span'), remove = document.createElement('button');
      name.textContent = other.title;
      remove.type = 'button';
      remove.dataset.pixelIcon = 'trash';
      remove.dataset.storyUnlink = link.id;
      remove.setAttribute('aria-label', 'Убрать связь с заметкой «' + other.title + '»');
      row.append(name, remove);
      return [row];
    }));
  }
  function placeCard(card, note) {
    card.style.left = note.x + 'px';
    card.style.top = note.y + 'px';
  }
  function createCard(note) {
    const card = document.createElement('article'), title = document.createElement('button');
    const body = document.createElement('p'), pin = document.createElement('button');
    card.className = 'story-note';
    card.dataset.storyNote = note.id;
    placeCard(card, note);
    title.type = 'button';
    title.className = 'story-note-title';
    title.title = 'Щёлкни для редактирования, потяни для перемещения';
    title.textContent = note.title;
    if (note.kind === 'text') {
      card.classList.add('story-free-text');
      title.textContent = note.body;
      card.append(title);
      renderedNotes.set(card, note);
      return card;
    }
    if (/^#[0-9a-f]{6}$/i.test(note.color)) {
      card.classList.add('note-with-accent');
      card.style.setProperty('--note-accent', note.color);
    }
    if (note.icon) title.dataset.pixelIcon = RulesProfile.icon(note.icon);
    body.className = 'story-note-body';
    body.textContent = note.body;
    pin.type = 'button';
    pin.className = 'story-pin';
    pin.title = 'Потяни к другой карточке, чтобы связать';
    pin.setAttribute('aria-label', 'Связать заметку «' + note.title + '»');
    card.append(title);
    const images = note.images ?? [];
    if (images.length) {
      const attachments = document.createElement('div');
      attachments.className = 'story-note-images';
      for (const asset of images) {
        const image = document.createElement('img');
        image.className = 'story-note-image';
        image.alt = '';
        image.src = assetURL(asset, true);
        image.loading = 'lazy';
        image.decoding = 'async';
        image.onload = () => { if (card.isConnected && !gesture) drawRopes(); };
        image.draggable = false;
        attachments.append(image);
      }
      card.append(attachments);
    }
    card.append(body, pin);
    renderedNotes.set(card, note);
    return card;
  }
  function render(cameraChanged = false) {
    if (gesture && gesture.kind !== 'pan') return;
    const story = getStory();
    if (!story) return;
    const large = story.notes.length >= 70;
    const key = large ? [Math.floor(cameraX * zoom / 120), Math.floor(cameraY * zoom / 120), zoom,
      viewport.clientWidth, viewport.clientHeight].join(':') : '';
    const frameChanged = visibleFrame !== key || cameraChanged === 'reveal';
    if (lastRender === story && (!cameraChanged || !frameChanged)) return;
    const previous = lastRender;
    lastRender = story;
    visibleFrame = key;
    const focused = document.activeElement?.closest('[data-story-note]')?.dataset.storyNote;
    if (story.notes !== previous?.notes || mountedNotes !== large || frameChanged) {
      mountedNotes = large;
      const bounds = frameBounds(350 / zoom);
      const existing = new Map([...cards.children].map(card => [card.dataset.storyNote, card]));
      for (const note of story.notes) {
        if (large && note.id !== focused && note.id !== editing && note.id !== source &&
            !intersects(bounds, noteBounds(note))) continue;
        const card = existing.get(note.id);
        const before = card && renderedNotes.get(card);
        existing.delete(note.id);
        if (previous && before === note) continue;
        if (!card) cards.append(createCard(note));
        else if (before.kind !== note.kind || before.title !== note.title || before.body !== note.body ||
          before.color !== note.color || before.icon !== note.icon ||
          (before.images ?? []).join(',') !== (note.images ?? []).join(',')) card.replaceWith(createCard(note));
        else {
          placeCard(card, note);
          renderedNotes.set(card, note);
        }
      }
      for (const card of existing.values()) card.remove();
    }
    if (story.strokes !== previous?.strokes) strokes.replaceChildren(...story.strokes.flatMap(mark => {
      const d = drawStroke(mark.points), path = pathElement(d, 'story-mark'), hit = pathElement(d, 'story-hit');
      path.style.stroke = mark.color;
      path.style.strokeWidth = mark.width;
      hit.style.strokeWidth = Math.max(15, mark.width);
      hit.dataset.storyStroke = mark.id;
      return [path, hit];
    }));
    get('story-empty').hidden = !!story.notes.length || !!story.strokes.length;
    if (source && !story.notes.some(note => note.id === source)) source = null;
    drawRopes();
    updateControls();
    if (focused && !cards.contains(document.activeElement)) cardFor(focused)?.querySelector('.story-note-title').focus({ preventScroll: true });
    if (dialog.open && story !== previous) fillLinks();
  }
  function firstFreePosition(fields) {
    const left = cameraX + 16 / zoom, top = cameraY + 16 / zoom;
    const visible = new Map([...cards.children].map(card => [card.dataset.storyNote, cardBounds(card)]));
    const all = getStory().notes.map(note => visible.get(note.id) ?? noteBounds(note));
    const candidate = createCard({ ...fields, id: '', x: 0, y: 0 });
    candidate.style.visibility = 'hidden';
    cards.append(candidate);
    const { width, height } = cardBounds(candidate);
    candidate.remove();
    const columns = Math.max(1, Math.floor(viewport.clientWidth / zoom / (width + 20)));
    let index = 0, x, y;
    do {
      x = left + index % columns * (width + 20);
      y = top + Math.floor(index / columns) * (height + 20);
      index++;
    } while (y < limit && all.some(note =>
      x < note.x + note.width + 8 && x + width + 8 > note.x &&
      y < note.y + note.height + 8 && y + height + 8 > note.y));
    return { x, y };
  }
  function edit(note, position, freeText = note?.kind === 'text') {
    editing = note?.id ?? null;
    editingText = freeText;
    newPosition = position;
    get('story-title').value = note?.title ?? '';
    get('story-body').value = note?.body ?? '';
    get('story-body').required = freeText;
    get('story-dialog-title').textContent = freeText ? 'Текст на доске' : 'Сюжетная заметка';
    get('story-title').parentElement.hidden = freeText;
    get('story-image-tools').hidden = freeText;
    get('story-style-fields').hidden = freeText;
    color.value = note?.color ?? '';
    icon.value = note?.icon ?? '';
    imageDraft.reset(note?.images);
    get('story-delete').hidden = !note;
    get('story-pin-map').hidden = !note;
    get('story-pin-map').onclick = () => { if (note) { closeDialog(dialog); pinNote(note); } };
    fillLinks();
    openDialog(dialog.id);
    if (freeText) get('story-body').focus();
  }
  async function connect(from, to) {
    source = null;
    updateControls();
    if (from !== to) await dispatch('story:link', { from, to });
  }
  get('story-add').onclick = () => edit();
  get('story-zoom-out').onclick = () => changeZoom(-1);
  get('story-zoom-reset').onclick = () => changeZoom(0);
  get('story-zoom-in').onclick = () => changeZoom(1);
  get('story-home').onclick = () => {
    const { notes, strokes } = getStory();
    const marker = notes[0];
    const [x, y] = marker ? [marker.x, marker.y] : strokes[0]?.points[0] ?? [16, 16];
    moveCamera(x - 16 / zoom, y - 16 / zoom);
    viewport.focus({ preventScroll: true });
  };
  get('story-form').onsubmit = async event => {
    event.preventDefault();
    if (imageDraft.busy) return;
    const fields = editingText ? { kind: 'text', body: get('story-body').value } :
      { title: get('story-title').value, body: get('story-body').value, images: imageDraft.assets, color: color.value, icon: icon.value };
    const position = editing ? null : newPosition ?? firstFreePosition(fields);
    const response = await dispatch('story:save', { id: editing, ...position, ...fields });
    if (response?.ok) {
      if (editingText) { tool = 'move'; updateControls(); }
      closeDialog(dialog);
    }
  };
  get('story-delete').onclick = async () => {
    if (await askConfirmation(editingText ? 'Удалить текст?' : 'Удалить заметку и её связи?') &&
        (await dispatch('story:remove', { id: editing }))?.ok) closeDialog(dialog);
  };
  get('story-links').onclick = event => {
    const id = event.target.closest('[data-story-unlink]')?.dataset.storyUnlink;
    if (id) dispatch('story:unlink', { id });
  };
  document.querySelectorAll('[data-story-tool]').forEach(button => {
    button.onclick = () => { tool = button.dataset.storyTool; source = null; updateControls(); };
  });
  cards.onclick = event => {
    if (ignoreClick || tool !== 'move') return;
    const card = event.target.closest('[data-story-note]');
    if (!card) return;
    const id = card.dataset.storyNote;
    if (source) {
      if (source === id) { source = null; updateControls(); }
      else connect(source, id);
    } else if (event.target.closest('.story-pin')) {
      source = id;
      updateControls();
    } else if (event.target.closest('.story-note-title')) {
      const note = getStory().notes.find(item => item.id === id);
      if (note) edit(note);
    }
  };
  viewport.addEventListener('dblclick', event => {
    if (!ignoreClick && tool === 'move' && !event.target.closest('[data-story-note]')) edit(null, pointAt(event));
  });
  function eraseAt(event) {
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-story-stroke]');
    if (!hit) return;
    gesture.removed.add(hit.dataset.storyStroke);
    hit.previousElementSibling.style.visibility = 'hidden';
    hit.style.visibility = 'hidden';
  }
  function move(event) {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const point = pointAt(event);
    const dx = event.clientX - gesture.clientX, dy = event.clientY - gesture.clientY;
    gesture.moved ||= Math.hypot(dx, dy) > 3;
    if (gesture.kind === 'link' && gesture.moved) {
      draftPath.setAttribute('class', 'story-rope-preview');
      draftPath.setAttribute('d', ropePath(edgeOf(cardBounds(gesture.card), point), point));
    }
    if (gesture.kind === 'move' && gesture.moved) {
      const { note, offset, card } = gesture;
      gesture.position = { id: note.id, x: coordinate(point.x - offset.x), y: coordinate(point.y - offset.y) };
      placeCard(card, gesture.position);
      drawRopes();
    }
    if (gesture.kind === 'pan') moveCamera(gesture.left - dx / zoom, gesture.top - dy / zoom);
    if (gesture.kind === 'pen' && gesture.points.length < 2000) {
      const [lastX, lastY] = gesture.points.at(-1);
      if (Math.hypot(point.x - lastX, point.y - lastY) >= 2) gesture.points.push([point.x, point.y]);
      draftPath.setAttribute('d', drawStroke(gesture.points));
    }
    if (gesture.kind === 'eraser') eraseAt(event);
  }
  function finish(event, apply) {
    if (!gesture || (event && event.pointerId !== gesture.pointerId)) return false;
    const completed = gesture;
    gesture = null;
    completed.card?.classList.remove('moving');
    viewport.classList.remove('panning');
    if (completed.capture.hasPointerCapture(completed.pointerId)) completed.capture.releasePointerCapture(completed.pointerId);
    draftPath.removeAttribute('d');
    draftPath.removeAttribute('style');
    draftPath.removeAttribute('class');
    ignoreClick = completed.moved;
    setTimeout(() => { ignoreClick = false; }, 0);
    if (!apply) { lastRender = null; render(); return true; }
    if (completed.kind === 'move' && completed.position) dispatch('story:move', completed.position).then(restoreOnFailure);
    if (completed.kind === 'link' && completed.moved) {
      const id = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-story-note]')?.dataset.storyNote;
      if (id) connect(completed.id, id);
    }
    if (completed.kind === 'pen') dispatch('story:draw', { points: completed.points, width: completed.width, color: completed.color });
    if (completed.kind === 'eraser' && completed.removed.size) dispatch('story:erase', { ids: [...completed.removed] }).then(restoreOnFailure);
    render();
    return true;
  }
  function restoreOnFailure(response) {
    if (!response?.ok) { lastRender = null; render(); }
  }
  viewport.addEventListener('pointerdown', event => {
    if (gesture || (event.button !== 0 && event.button !== 1)) return;
    const card = event.target.closest('[data-story-note]');
    const note = card && getStory().notes.find(item => item.id === card.dataset.storyNote);
    if (event.button === 0 && tool === 'text') {
      if (!card) { event.preventDefault(); edit(null, pointAt(event), true); }
      return;
    }
    if (event.button === 0 && card && (tool !== 'move' || (!event.target.closest('.story-pin, .story-note-title')))) return;
    const point = pointAt(event);
    const capture = card ? event.target : viewport;
    const input = { capture, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, moved: false };
    if (event.button === 1 || (tool === 'move' && !note)) {
      gesture = { ...input, kind: 'pan', left: cameraX, top: cameraY };
      viewport.classList.add('panning');
    } else if (note) {
      const kind = event.target.closest('.story-pin') ? 'link' : 'move';
      gesture = { ...input, kind, id: note.id, note, card, offset: { x: point.x - note.x, y: point.y - note.y } };
      if (kind === 'move') card.classList.add('moving');
    } else if (tool === 'pen') {
      const color = get('story-color').value, width = Number(get('story-width').value);
      gesture = { ...input, kind: 'pen', points: [[point.x, point.y]], width, color };
      draftPath.style.stroke = color;
      draftPath.style.strokeWidth = width;
      draftPath.setAttribute('d', drawStroke(gesture.points));
    } else {
      gesture = { ...input, kind: 'eraser', removed: new Set() };
      eraseAt(event);
    }
    capture.setPointerCapture(event.pointerId);
    if (!card || event.button === 1) { event.preventDefault(); viewport.focus({ preventScroll: true }); }
  });
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    if (gesture) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.deltaY) {
        const bounds = viewport.getBoundingClientRect();
        changeZoom(-Math.sign(event.deltaY), event.clientX - bounds.left, event.clientY - bounds.top);
      }
      return;
    }
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const horizontal = event.shiftKey && !event.deltaX;
    moveCamera(cameraX + (horizontal ? event.deltaY : event.deltaX) * unit / zoom,
      cameraY + (horizontal ? 0 : event.deltaY) * unit / zoom);
  }, { passive: false });
  cards.addEventListener('focusin', event => {
    if (gesture) return;
    const card = event.target.closest('.story-note');
    const target = card.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    if (target.right <= frame.left || target.left >= frame.right ||
        target.bottom <= frame.top || target.top >= frame.bottom) {
      moveCamera(card.offsetLeft - 16 / zoom, card.offsetTop - 16 / zoom);
    }
  });
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', event => finish(event, true));
  viewport.addEventListener('pointercancel', event => finish(event, false));
  viewport.addEventListener('lostpointercapture', event => finish(event, false));
  viewport.addEventListener('keydown', event => {
    if (event.key !== 'Escape') {
      if (event.target !== viewport || gesture || event.altKey || event.ctrlKey || event.metaKey) return;
      const offset = { ArrowLeft: [-48, 0], ArrowRight: [48, 0], ArrowUp: [0, -48], ArrowDown: [0, 48],
        PageUp: [0, -viewport.clientHeight + 32], PageDown: [0, viewport.clientHeight - 32] }[event.key];
      if (offset) {
        event.preventDefault();
        moveCamera(cameraX + offset[0] / zoom, cameraY + offset[1] / zoom);
      }
      return;
    }
    const canceled = finish(null, false) || !!source || tool === 'text';
    if (canceled) {
      if (tool === 'text') tool = 'move';
      source = null;
      event.stopPropagation();
      event.preventDefault();
      updateControls();
    }
  });
  new ResizeObserver(() => {
    if (getStory() && viewport.clientWidth) {
      if (getStory().notes.length >= 70) render(true);
      drawRopes();
    }
  }).observe(viewport);
  function reveal(id) {
    const note = getStory().notes.find(item => item.id === id);
    if (!note) return;
    const inset = 16 / zoom;
    const { width, height } = noteBounds(note);
    moveCamera(note.x - Math.max(inset, (viewport.clientWidth / zoom - width) / 2),
      note.y - Math.max(inset, (viewport.clientHeight / zoom - height) / 2));
    render('reveal');
    const card = cardFor(id);
    if (!card) return;
    card.classList.add('revealed');
    card.querySelector('.story-note-title').focus({ preventScroll: true });
    setTimeout(() => card.classList.remove('revealed'), 1600);
  }
  return { render, reveal, pasteNewNote: () => { edit(); imageDraft.pasteImage(); } };
}
