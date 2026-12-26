// Relink only typed asset fields. Never search/replace in the serialized
// manuscript, descriptions, URLs or player-visible names.
const { assetPattern } = require('./campaigns.cjs');

const imageFile = /\.(webp|gif|png|jpe?g)$/i;
function replaceMedia(state, from, to) {
  if (typeof from !== 'string' || typeof to !== 'string' || !assetPattern.test(from) ||
      !assetPattern.test(to) || imageFile.test(from) !== imageFile.test(to) || from === to) {
    throw new Error('Проверь формат нового файла');
  }
  let count = 0;
  const replace = value => {
    if (value !== from) return value;
    count++;
    return to;
  };
  const field = (item, key) => {
    if (item?.[key] !== from) return item;
    if ((key === 'image') !== imageFile.test(to)) throw new Error('Проверь формат нового файла');
    return { ...item, [key]: replace(from) };
  };
  const image = item => field(item, 'image');
  const audio = item => field(item, 'asset');
  const terrainItem = item => {
    if (item.kind === 'item') return image(item);
    if (item.kind !== 'sound') return item;
    if (item.asset === from && !/\.mp3$/i.test(to)) throw new Error('Для звука на карте выбери MP3');
    return audio(item);
  };
  function children(item, key, change) {
    if (!Array.isArray(item?.[key])) return item;
    const before = count;
    const updated = item[key].map(change);
    return before === count ? item : { ...item, [key]: updated };
  }
  const scope = (item, key, change) => {
    if (!item?.[key]) return item;
    const updated = change(item[key]);
    return updated === item[key] ? item : { ...item, [key]: updated };
  };
  let next = children(state, 'boards', board =>
    children(scope(board, 'map', image), 'terrain', terrainItem));
  next = children(next, 'battles', battle => children(battle, 'combatants', image));
  next = children(next, 'gallery', image);
  next = children(next, 'library', image);
  next = scope(next, 'music', music => children(music, 'tracks', audio));
  next = scope(next, 'story', story => children(story, 'notes', note => children(note, 'images', replace)));
  next = scope(next, 'adventureBook', book => children(book, 'pages', page => children(page, 'runs', image)));
  if (!count) throw new Error('Ссылка на файл уже изменилась. Запусти проверку ещё раз.');

  // A later undo/redo of a terrain or grid edit should not bring back the
  // missing path. No history step is added or lost by repairing a file.
  function remapStep(entry) {
    const updated = children(entry, 'terrain', terrainItem);
    if (entry.field === 'map') return scope(updated, 'previous', image);
    if (entry.field === 'terrain') return children(updated, 'previous', terrainItem);
    return updated;
  }
  return { state: { ...next, revision: state.revision + 1 }, count, remapStep };
}

module.exports = { replaceMedia, imageFile };
