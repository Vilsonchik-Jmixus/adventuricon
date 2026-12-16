// A table has a shared speaker. Use the loudest unobstructed listener once,
// regardless of how many party members are in range.
function mapSoundGain(source, listeners, walls, geometry) {
  let nearest = source.radius;
  for (const center of listeners) {
    const d = Math.hypot(center.x - source.a.x, center.y - source.a.y);
    if (d < nearest && !geometry.blocked(walls, source.a, center)) nearest = d;
  }
  return 1 - nearest / source.radius;
}
if (typeof module !== 'undefined') module.exports = { mapSoundGain };

function createMapAudio({ getState, getPoint, assetURL, toast, context, openDialog, closeDialog, dispatch,
  soundTool, selectSoundTool }) {
  const el = id => document.getElementById('map-sound-' + id);
  const layer = document.createElement('div');
  layer.id = 'map-sounds';
  document.getElementById('map-world').append(layer);
  const sources = new Map();
  const library = new Map((window.MapSoundLibrary ?? []).map(sound => [sound.id, sound]));
  const url = s => s.asset ? assetURL(s.asset) : library.get(s.preset)?.src;
  const hit = e => sources.get(e.target.closest('[data-map-sound]')?.dataset.mapSound)?.source;
  let scene, campaignId, terrain, tokens, actors, grid, brush, edit, sample;
  function status(entry) {
    const { source, button, audio, gain } = entry;
    const action = audio ? 'Остановить' : gain ? 'Воспроизвести' : 'Вне зоны слышимости';
    button.title = source.name + ' · ' + action + ' · ПКМ — настройки';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(!!audio));
    button.dataset.pixelIcon = audio ? 'stop' : 'music';
    button.dataset.mode = source.trigger;
  }
  function stop(entry) {
    const { audio } = entry;
    if (!audio) return;
    entry.audio = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    status(entry);
  }
  function play(entry) {
    const { source } = entry;
    const src = url(source);
    if (!src) return toast('Источник звука не найден');
    const audio = entry.audio = new Audio(src);
    audio.loop = source.loop;
    audio.volume = source.volume / 100 * entry.gain;
    audio.onended = () => { if (entry.audio === audio) stop(entry); };
    status(entry);
    audio.play().catch(() => {
      if (entry.audio !== audio) return;
      stop(entry);
      toast('Не удалось воспроизвести «' + source.name + '». Проверь файл в настройках звука.');
    });
  }
  function toggle(id) {
    const entry = sources.get(id);
    if (!entry) return;
    if (entry.audio) return stop(entry);
    if (!entry.gain) return toast('Звук не достигает группы. Проверь радиус, стены и двери. Прослушивание доступно по ПКМ.');
    play(entry);
  }
  function marker(source) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.mapSound = source.id;
    button.onclick = event => {
      // In the editor pointerUp already distinguishes a click from a radius drag.
      if (!event.detail || !layer.dataset.editor) toggle(source.id);
    };
    button.oncontextmenu = event => {
      event.preventDefault();
      event.stopPropagation();
      open(sources.get(source.id).source);
    };
    layer.append(button);
    return { button };
  }
  function position(zoom, editing, tool) {
    layer.dataset.editor = editing ? tool : '';
    for (const { source, button } of sources.values()) {
      button.style.left = source.a.x * zoom + 'px';
      button.style.top = source.a.y * zoom + 'px';
    }
  }
  // Only the master owns audio. Update on committed state, including the fast
  // path for token-only changes and scene switches while the map is hidden.
  function sync(state, campaign) {
    const switched = scene !== state.activeMapId || campaignId !== campaign;
    if (switched) {
      for (const entry of sources.values()) stop(entry);
      sources.clear();
      layer.replaceChildren();
      brush = null;
      scene = state.activeMapId;
      campaignId = campaign;
      if (dialog.open) closeDialog(dialog);
    } else if (terrain === state.terrain && tokens === state.tokens && actors === state.mapCombatants && grid === state.map) return;
    const changed = switched || terrain !== state.terrain;
    terrain = state.terrain;
    tokens = state.tokens;
    actors = state.mapCombatants;
    grid = state.map;
    if (changed) {
      const updated = new Map(terrain.filter(item => item.kind === 'sound').map(item => [item.id, item]));
      for (const [id, entry] of sources) {
        if (updated.has(id)) continue;
        stop(entry);
        entry.button.remove();
        sources.delete(id);
      }
      for (const [id, source] of updated) {
        const entry = sources.get(id) ?? marker(source);
        const old = entry.source;
        if (old && (old.asset !== source.asset || old.preset !== source.preset ||
            old.trigger !== source.trigger || old.loop !== source.loop)) {
          stop(entry);
          entry.inside = false;
        }
        entry.source = source;
        sources.set(id, entry);
      }
    }
    if (!sources.size) return;
    const party = new Map(actors.filter(actor => actor.role !== 'enemy' && actor.hp > 0).map(actor => [actor.id, actor]));
    const listeners = tokens.filter(token => !token.hidden && party.has(token.combatantId)).map(token =>
      MapGeometry.tokenCenter(grid, { ...token, size: TokenStyle.size(party.get(token.combatantId).tokenSize) }));
    const walls = MapGeometry.blockingWalls(terrain);
    for (const entry of sources.values()) {
      const { source } = entry;
      const gain = mapSoundGain(source, listeners, walls, MapGeometry);
      const entering = !entry.inside && gain > 0;
      const leaving = entry.inside && gain === 0;
      const previous = entry.gain;
      entry.inside = gain > 0;
      entry.gain = listeners.length ? gain : 1;
      if (leaving || !entry.gain) stop(entry);
      if (entering && source.trigger === 'auto' && !entry.audio) play(entry);
      if (entry.audio) entry.audio.volume = source.volume / 100 * entry.gain;
      if (changed || !!previous !== !!entry.gain) status(entry);
    }
  }
  function draw(ctx, source, unit, walls, selected) {
    const { a, radius } = source;
    if (radius < 1) return;
    ctx.save();
    ctx.strokeStyle = selected ? '#fff1b2' : '#85d9ef';
    ctx.lineWidth = unit;
    ctx.setLineDash([unit * 3, unit * 2]);
    ctx.beginPath();
    ctx.arc(a.x, a.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    if (selected) {
      const outline = MapGeometry.lightPolygon(a, radius, walls);
      ctx.beginPath();
      for (const { x, y } of outline) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.setLineDash([]);
      ctx.fillStyle = '#66dcee35';
      ctx.fill();
      ctx.strokeStyle = '#7be6ff';
      ctx.stroke();
    }
    ctx.restore();
  }

  const dialog = el('dialog'), form = el('form'), choices = el('source'), progress = el('progress');
  const loop = el('loop'), trigger = el('trigger'), volume = el('volume'), label = el('name');
  const radius = el('radius'), listen = el('listen'), link = el('url');
  const hint = 'Перетащи MP3 или вставь файл либо ссылку YouTube через Ctrl+V.';
  function stopSample() {
    if (!sample) return;
    sample.pause();
    sample.removeAttribute('src');
    sample.load();
    sample = null;
    listen.textContent = 'Послушать';
    listen.dataset.pixelIcon = 'play';
  }
  function options() {
    const selected = edit.sounds.get(choices.value);
    return { preset: selected.id ?? null, asset: selected.asset ?? null, name: label.value.trim() || selected.name,
      volume: volume.valueAsNumber, radius: radius.valueAsNumber, trigger: trigger.value, loop: loop.checked };
  }
  function useChoice() {
    stopSample();
    const item = edit.sounds.get(choices.value);
    if (!label.value.trim() || label.value === edit.initial) label.value = item.name;
    edit.initial = item.name;
    loop.checked = !!item.loop;
    trigger.value = item.loop ? 'auto' : 'manual';
  }
  function addChoice(item) {
    const key = item.id ?? item.asset;
    if (edit.sounds.has(key)) return;
    edit.sounds.set(key, item);
    const category = item.category || 'Мои MP3';
    if (!edit.groups.has(category)) {
      const group = document.createElement('optgroup');
      group.label = category;
      choices.append(group);
      edit.groups.set(category, group);
    }
    edit.groups.get(category).append(new Option(item.name, key));
  }
  function busy(value) {
    edit.busy = value;
    for (const id of ['source', 'submit', 'file', 'link', 'listen', 'url']) el(id).disabled = value;
  }
  async function importAudio(value) {
    const session = edit;
    if (!session || session.busy) return;
    stopSample();
    session.downloading = typeof value === 'string';
    busy(true);
    progress.textContent = typeof value === 'string' ? 'Загружаю MP3 с YouTube…' : 'Открываю MP3…';
    let result;
    try { result = await window.dm.importMapSound(value); }
    catch (error) { result = { error: error.message }; }
    session.downloading = false;
    if (edit !== session || !dialog.open) return;
    busy(false);
    if (!result?.ok) {
      progress.textContent = result?.canceled ? hint : result?.error || 'Не удалось загрузить MP3';
      return;
    }
    addChoice({ name: result.title || 'Мой MP3', asset: result.asset });
    choices.value = result.asset;
    useChoice();
    link.value = '';
    progress.textContent = 'MP3 добавлен. Выбери режим запуска и громкость.';
  }
  function open(source, placement) {
    if (dialog.open) return;
    const value = source ?? brush;
    const preset = library.get(value?.preset) ?? library.values().next().value;
    if (!preset) return toast('Библиотека звуков не загрузилась');
    edit = { source, placement, context: context(), groups: new Map(), sounds: new Map() };
    choices.replaceChildren();
    for (const item of library.values()) addChoice(item);
    const state = getState();
    for (const track of state.music.tracks) {
      if (/\.mp3$/i.test(track.asset)) addChoice({ name: track.title, asset: track.asset });
    }
    for (const item of state.terrain) {
      if (item.kind === 'sound' && item.asset) addChoice({ name: item.name, asset: item.asset, loop: item.loop });
    }
    if (value?.asset) addChoice({ name: value.name, asset: value.asset });
    choices.value = value?.asset || preset.id;
    label.value = value?.name || preset.name;
    edit.initial = choices.options[choices.selectedIndex].text;
    loop.checked = value?.loop ?? preset.loop;
    trigger.value = value?.trigger ?? (loop.checked ? 'auto' : 'manual');
    radius.value = Math.round(placement?.radius || value?.radius || state.map.grid * 4);
    volume.value = value?.volume ?? 65;
    link.value = '';
    el('percent').value = volume.value + '%';
    progress.textContent = hint;
    el('title').textContent = source ? 'Источник звука' : placement ? 'Добавить звук' : 'Новые источники звука';
    el('placement').textContent = source || placement ? 'По ноте можно щёлкнуть для запуска и остановки. ПКМ открывает настройки.'
      : 'После сохранения щёлкни по карте или протяни мышью для выбора радиуса. Настройка действует до смены карты.';
    el('submit').textContent = placement ? 'Поставить' : 'Применить';
    busy(false);
    openDialog(dialog.id);
  }
  function place(item) {
    const radius = item.radius < 8 ? brush?.radius ?? getState().map.grid * 4 : Math.min(item.radius, 8192);
    if (brush) dispatch('terrain:add', { ...brush, ...item, radius }, context());
    else open(null, { ...item, radius });
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const session = edit;
    if (!session || session.busy) return;
    if (link.value.trim()) return importAudio(link.value.trim());
    const settings = options();
    const { source, placement } = session;
    if (source || placement) {
      busy(true);
      const reply = source ? await dispatch('terrain:edit-sound', { id: source.id, ...settings }, session.context)
        : await dispatch('terrain:add', { kind: 'sound', a: placement.a, ...settings }, session.context);
      if (edit !== session || !dialog.open) return;
      busy(false);
      if (!reply?.ok) {
        progress.textContent = reply?.error || 'Не удалось сохранить звук';
        return;
      }
    } else {
      brush = settings;
      selectSoundTool();
    }
    closeDialog(dialog);
  };
  el('file').onclick = () => importAudio();
  el('link').onclick = () => link.value.trim() ? importAudio(link.value.trim()) : link.focus();
  choices.onchange = useChoice;
  listen.onclick = async () => {
    if (sample) return stopSample();
    const preview = sample = new Audio(url(options()));
    preview.volume = volume.valueAsNumber / 100;
    preview.onended = () => { if (preview === sample) stopSample(); };
    listen.textContent = 'Остановить';
    listen.dataset.pixelIcon = 'stop';
    try { await preview.play(); }
    catch {
      if (sample !== preview) return;
      stopSample();
      progress.textContent = 'Проверь аудиофайл. Не удалось воспроизвести звук.';
    }
  };
  volume.oninput = () => {
    el('percent').value = volume.value + '%';
    if (sample) sample.volume = volume.valueAsNumber / 100;
  };
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (edit?.downloading) window.dm.cancelMapSound();
    stopSample();
    edit = null;
  });
  function transfer(data) {
    const file = Array.from(data.files).find(file => /\.mp3$/i.test(file.name));
    const text = data.getData('text/plain').trim();
    return file || (/^(?:https?:\/\/)?(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i.test(text) && text);
  }
  function drop(event) {
    const value = transfer(event.dataTransfer);
    if (!value) return false;
    const a = getPoint(event);
    if (a.x < 0 || a.y < 0) return false;
    open(null, { a });
    importAudio(value);
    return true;
  }
  dialog.ondragover = event => event.preventDefault();
  dialog.ondrop = event => {
    event.preventDefault();
    const value = transfer(event.dataTransfer);
    if (value) importAudio(value);
  };
  document.addEventListener('paste', event => {
    if (!dialog.open && (!soundTool() || document.querySelector('dialog[open]'))) return;
    const value = transfer(event.clipboardData);
    if (!value) return;
    event.preventDefault();
    if (!dialog.open) open();
    importAudio(value);
  });
  return { sync, toggle, hit, position, draw, open, place, drop, pasting: soundTool };
}
