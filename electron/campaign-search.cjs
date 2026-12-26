const normalize = value => String(value ?? '').toLowerCase().replaceAll('ё', 'е');

// Reuse immutable sections between queries. Moving a token or changing a song
// must not rebuild searchable prose for every character, note and book page.
const sections = new WeakMap();
function index(items, build, key = items) {
  if (!Array.isArray(items)) return [];
  let rows = sections.get(key);
  if (!rows) {
    rows = [];
    const add = (kind, item, title, detail = '', parentId) => {
      rows.push({ kind, id: item.id, parentId, title, detail,
        name: normalize(title), description: normalize(detail) });
    };
    items.forEach((item, i) => build(add, item, i));
    sections.set(key, rows);
  }
  return rows;
}

function searchCampaign(state, query, filter = 'all') {
  const words = normalize(query).trim().slice(0, 160).split(/\s+/).filter(Boolean);
  if (!words.length && filter === 'all') return [];
  const results = [];
  function scan(rows) {
    for (const { kind, id, parentId, title, detail, name, description } of rows) {
      if (filter !== 'all' && kind !== filter) continue;
      let score = 0, pos = -1, matched = true;
      for (const word of words) {
        const at = name.indexOf(word);
        if (at >= 0) score += at === 0 ? 3 : 2;
        else {
          const hit = description.indexOf(word);
          if (hit < 0) { matched = false; break; }
          if (pos < 0) pos = hit;
        }
      }
      if (!matched) continue;
      const start = Math.max(0, pos - 28);
      results.push({ kind, id, parentId, title, detail: detail.slice(start, start + 125), score });
    }
  }
  scan(index(state.scenes, (add, item) => add('scene', item, item.title)));
  scan(index(state.boards, (add, item) => add('map', item, item.title)));
  // Roster arrays can survive a battle rename, so include the parent title
  // in the cache key by indexing the battle objects, not just their actors.
  for (const battle of state.battles) {
    scan(index([battle], (add, item) => {
      add('battle', item, item.title);
      for (const actor of item.combatants) add('actor', actor, actor.name, item.title, item.id);
    }, battle));
  }
  scan(index(state.story.notes, (add, item) => add('note', item, item.title, item.body)));
  scan(index(state.library, (add, item) => add('template', item, item.name)));
  scan(index(state.music?.tracks, (add, item) => add('track', item, item.title, item.folder)));
  scan(index(state.gallery, (add, item) => add('gallery', item, item.title)));
  scan(index(state.journal.sessions, (add, session) => {
    add('session', session, session.title);
    for (const entry of session.entries) add('entry', entry, session.title, entry.body, session.id);
  }));
  scan(index(state.adventureBook?.pages, (add, page, i) => {
    if (page?.id && Array.isArray(page.runs)) {
      add('page', page, page.title || 'Страница ' + (i + 1), page.runs.map(run => run?.text ?? ' ').join(''));
    }
  }));
  return results.sort((a, b) => b.score - a.score).slice(0, 60);
}

module.exports = { searchCampaign };
