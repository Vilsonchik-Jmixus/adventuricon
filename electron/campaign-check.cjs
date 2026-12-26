const { readBook } = require('./adventure-book.cjs');
const { Locations } = require('../ui/locations.js');

// Inspect one immutable revision on demand. Never open a scene, start a
// track or send the manuscript to a player window during a check.
async function inspectCampaign(state, fileExists) {
  const boards = new Map(state.boards.map(item => [item.id, item]));
  const actors = new Map(state.battles.flatMap(battle =>
    battle.combatants.map(actor => [actor.id, { actor, battleId: battle.id }])));
  const pages = state.adventureBook?.pages ?? [];
  const ids = items => new Set(items.map(item => item.id));
  const groups = {
    page: Array.isArray(pages) ? ids(pages.filter(Boolean)) : new Set(), map: boards,
    battle: ids(state.battles), note: ids(state.story.notes), template: ids(state.library),
    gallery: ids(state.gallery), scene: ids(state.scenes), track: ids(state.music.tracks)
  };
  const assets = new Map(), issues = [];
  let references = 0, count = 0;
  function warn(owner, message) {
    count++;
    if (issues.length < 200) issues.push({ ...owner, message });
  }
  function file(owner, asset, message) {
    if (!asset) return;
    if (!assets.has(asset)) assets.set(asset, []);
    assets.get(asset).push({ owner, message });
  }
  function link(owner, kind, id, message, parentId) {
    if (!id) return;
    references++;
    const valid = kind === 'actor' ? actors.has(id) && (!parentId || actors.get(id).battleId === parentId)
      : kind === 'portrait' ? !!actors.get(id)?.actor.image
      : kind === 'location' ? !!Locations.get(id) : groups[kind]?.has(id);
    if (!valid) warn(owner, message);
  }
  try {
    if (state.adventureBook) {
      const book = readBook(state.adventureBook);
      for (const [i, page] of book.pages.entries()) {
        const owner = { kind: 'page', id: page.id, title: 'Книга · ' + (page.title || 'Страница ' + (i + 1)) };
        for (const run of page.runs) {
          if (run.kind) link(owner, run.kind, run.id, 'Ссылка без цели «' + run.text.slice(0, 100) + '»', run.parentId);
          if (run.image) file(owner, run.image, 'Нет файла иллюстрации');
        }
      }
    }
  } catch (error) { warn({ title: 'Книга приключения' }, error.message); }
  for (const entry of state.scenes) {
    const owner = { kind: 'scene', id: entry.id, title: 'Сцена · ' + entry.title };
    link(owner, 'map', entry.mapId, 'Карта не найдена');
    link(owner, 'battle', entry.battleId, 'Бой не найден');
    link(owner, 'note', entry.noteId, 'Заметка не найдена');
    link(owner, 'track', entry.trackId, 'Трек не найден');
    for (const [i, image] of (entry.showQueue ?? []).entries()) {
      if (image.source !== 'map') link(owner, image.source, image.id, 'Нет изображения в очереди показа · ' + (i + 1));
    }
  }
  for (const board of state.boards) {
    const owner = { title: 'Карта · ' + board.title };
    file(owner, board.map.image, 'Нет файла карты');
    for (const pin of board.notePins) link(owner, 'note', pin.noteId, 'Метка без заметки');
    for (const token of board.tokens) link(owner, 'actor', token.combatantId, 'Жетон без персонажа');
    for (const item of board.terrain) {
      if (item.kind === 'portal') link(owner, 'map', item.targetMapId, 'Переход без карты');
      if (item.kind === 'sound') file(owner, item.asset, 'Нет файла звука «' + (item.name || 'Источник') + '»');
      if (item.kind === 'item') file(owner, item.image, 'Нет значка предмета «' + item.name + '»');
    }
  }
  for (const battle of state.battles) {
    const owner = { title: 'Бой · ' + battle.title };
    link(owner, 'map', battle.linkedMapId, 'Связанная карта не найдена');
    for (const actor of battle.combatants) file(owner, actor.image, 'Нет портрета «' + actor.name + '»');
    for (const event of battle.events) {
      const action = event.actions;
      if (!action) continue;
      const title = 'Событие «' + event.title + '» · ';
      link(owner, 'track', action.trackId, title + 'нет трека');
      link(owner, 'map', action.mapId, title + 'нет карты');
      link(owner, 'template', action.templateId, title + 'нет заготовки');
      if (action.doorId && boards.has(action.mapId)) {
        references++;
        if (!boards.get(action.mapId).terrain.some(item => item.kind === 'door' && item.id === action.doorId)) {
          warn(owner, title + 'нет двери');
        }
      }
    }
  }
  for (const note of state.story.notes) {
    const owner = { kind: 'note', id: note.id, title: 'Заметка · ' + note.title };
    for (const name of note.images ?? []) file(owner, name, 'Нет вложенной картинки');
  }
  for (const item of state.library) file({ title: 'Заготовка · ' + item.name }, item.image, 'Нет портрета');
  for (const item of state.gallery) file({ title: 'Галерея · ' + item.title }, item.image, 'Нет иллюстрации');
  for (const item of state.music.tracks) file({ title: 'Музыка · ' + item.title }, item.asset, 'Нет аудиофайла');
  const files = [...assets.keys()];
  for (let offset = 0; offset < files.length; offset += 12) {
    const batch = files.slice(offset, offset + 12);
    const found = await Promise.all(batch.map(fileExists));
    batch.forEach((name, i) => {
      if (found[i]) return;
      const affected = assets.get(name);
      for (const { owner, message } of affected) {
        warn({ ...owner, asset: name, uses: affected.length }, message);
      }
    });
  }
  return { issues, count, references, files: files.length, pages: groups.page.size, scenes: state.scenes.length };
}

module.exports = { inspectCampaign };
