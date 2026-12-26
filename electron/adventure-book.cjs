// The book is private to the main GM window. Persist only text, styles and
// references, never editor HTML or user-supplied URLs.
const { randomUUID } = require('node:crypto');
const kinds = new Set(['page', 'scene', 'map', 'battle', 'actor', 'template', 'note', 'track']);
const key = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const label = value => typeof value === 'string' ? value.slice(0, 120) : '';
const asset = name => typeof name === 'string' && /^[a-f0-9-]{1,70}\.(png|jpe?g|gif|webp)$/i.test(name);

function readPage(page) {
  if (!key(page?.id) || !Array.isArray(page.runs)) throw new Error('Повреждена страница книги');
  const runs = [];
  let images = 0, length = 0;
  for (const run of page.runs) {
    if (run?.image) {
      if (!asset(run.image)) throw new Error('Недопустимая иллюстрация');
      if (++images > 30) throw new Error('На странице уже 30 иллюстраций');
      runs.push({ image: run.image });
      continue;
    }
    if (typeof run?.text !== 'string') throw new Error('Некорректный фрагмент страницы');
    if (!run.text) continue;
    length += run.text.length;
    const fragment = { text: run.text };
    if (run.bold) fragment.bold = true;
    if (run.italic) fragment.italic = true;
    if (run.kind) {
      if (!kinds.has(run.kind) || !key(run.id) || (run.kind === 'actor' && !key(run.parentId))) {
        throw new Error('Некорректная ссылка в книге');
      }
      Object.assign(fragment, { kind: run.kind, id: run.id });
      if (run.kind === 'actor') fragment.parentId = run.parentId;
    }
    runs.push(fragment);
    if (length > 120000 || runs.length > 5000) throw new Error('Страница заполнена. Перенеси часть текста на следующую.');
  }
  return { id: page.id, title: label(page.title), runs, ...(page.pinned === true && { pinned: true }) };
}

function readBook(input) {
  if (!input?.pages?.length) {
    const id = randomUUID();
    return { title: '', current: id, pages: [{ id, title: '', runs: [] }] };
  }
  if (!Array.isArray(input.pages) || input.pages.length > 500) throw new Error('В книге может быть до 500 страниц');
  const pages = input.pages.map(readPage);
  const ids = new Set(pages.map(page => page.id));
  if (ids.size !== pages.length) throw new Error('Повторяющиеся страницы в книге');
  return { title: label(input.title), current: ids.has(input.current) ? input.current : pages[0].id, pages };
}

// One IPC edit touches only the changed page, even in a long campaign.
function editBook(book, change) {
  const pages = [...book.pages];
  const at = pages.findIndex(page => page.id === change.id);
  if (at < 0) throw new Error('Страница больше не существует');
  let current = change.id;
  switch (change.action) {
    case 'select': break;
    case 'pin': {
      const { pinned, ...page } = pages[at];
      pages[at] = pinned ? page : { ...page, pinned: true };
      break;
    }
    case 'write':
      pages[at] = readPage({ ...change, pinned: pages[at].pinned });
      break;
    case 'insert':
      if (pages.length >= 500) throw new Error('В книге уже 500 страниц');
      if (!key(change.newId) || pages.some(page => page.id === change.newId)) throw new Error('Неверный номер страницы');
      current = change.newId;
      pages.splice(at + 1, 0, { id: current, title: '', runs: [] });
      break;
    case 'remove':
      if (pages.length === 1) throw new Error('В книге должна остаться хотя бы одна страница');
      pages.splice(at, 1);
      current = pages[Math.min(at, pages.length - 1)].id;
      break;
    case 'move': {
      const to = at + change.delta;
      if (![1, -1].includes(change.delta) || !pages[to]) throw new Error('Нельзя переместить страницу');
      [pages[at], pages[to]] = [pages[to], pages[at]];
      break;
    }
    default: throw new Error('Неизвестное действие с книгой');
  }
  return { title: label(change.bookTitle ?? book.title), current, pages };
}

function bookReferences(state) {
  const reference = (kind, item) => ({ kind, id: item.id, title: item.title || item.name || 'Без названия' });
  return [
    ...state.scenes.map(item => reference('scene', item)),
    ...state.boards.map(item => reference('map', item)),
    ...state.battles.map(item => reference('battle', item)),
    ...state.battles.flatMap(battle => battle.combatants.map(actor => ({
      ...reference('actor', actor), detail: battle.title, parentId: battle.id
    }))),
    ...state.library.map(item => reference('template', item)),
    ...state.story.notes.map(item => reference('note', item)),
    ...state.music.tracks.map(item => reference('track', item))
  ];
}

module.exports = { readBook, editBook, bookReferences };
