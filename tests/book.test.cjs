const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readBook, editBook, bookReferences } = require('../electron/adventure-book.cjs');
const { createCampaignStore } = require('../electron/campaigns.cjs');
const { activeView, initialState, reducer } = require('../electron/model.cjs');

test('book edits preserve page identity, enforce bounds and avoid resending pages in workspace snapshots', () => {
  const initial = readBook();
  const first = initial.current;
  const written = editBook(initial, { action: 'write', id: first, title: 'Ключ', runs: [{ text: 'В тайнике', bold: true }] });
  const next = editBook(written, { action: 'insert', id: first, newId: 'second' });
  const moved = editBook(next, { action: 'move', id: 'second', delta: -1 });
  assert.equal(next.pages[0], written.pages[0]);
  assert.equal(moved.pages[1], written.pages[0]);
  assert.deepEqual(editBook(moved, { action: 'remove', id: 'second' }), written);
  assert.throws(() => editBook(moved, { action: 'move', id: 'second', delta: -1 }));
  assert.throws(() => editBook(initial, { action: 'remove', id: first }));
  assert.throws(() => editBook(initial, { action: 'write', id: first, runs: [{ text: 'x'.repeat(120001) }] }));
  const state = { ...initialState(), adventureBook: moved };
  assert.equal(activeView(state).adventureBook, undefined);
  assert.equal(reducer(state, { type: 'map:settings', payload: { zoom: 1.5 } }).adventureBook, moved);
});

test('book markup and references are normalized before use', () => {
  const page = { id: 'secret', runs: [{ text: '<script>', url: 'invalid', html: '<iframe>', italic: true }] };
  const book = readBook({ pages: [page], current: 'missing' });
  assert.equal(book.current, 'secret');
  assert.deepEqual(book.pages[0].runs, [{ text: '<script>', italic: true }]);
  const invalid = [
    { image: '../other.png' }, { image: 'file:///image.png' }, { image: 'https://example.org/file.png' },
    { kind: 'actor', id: 'npc', text: 'npc' }, { kind: 'url', id: 'url', text: 'url' }
  ];
  for (const item of invalid) assert.throws(() => readBook({ pages: [{ ...page, runs: [item] }] }));
  assert.throws(() => readBook({ pages: [page, page] }));
});

test('full campaign archives carry book images and playable links, isolated from other campaigns', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adventure-book-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const campaigns = createCampaignStore(root);
  const { state: base, assets } = campaigns.load('main');
  const state = reducer(base, { type: 'combatant:add', payload: { name: 'Хранитель', maxHp: 5 } });
  const actor = bookReferences(state).find(entry => entry.kind === 'actor');
  const image = '12ab34cd.png';
  fs.writeFileSync(path.join(assets, image), 'fixture');
  const runs = [{ text: 'Игра', bold: true }, { image }, { text: actor.title, ...actor }];
  state.adventureBook = readBook({ title: 'Сказ', pages: [{ id: 'first', title: 'Замок', runs }] });
  const file = path.join(root, 'campaign.tar.gz');
  await campaigns.exportArchive(file, state);
  const copy = campaigns.load(await campaigns.importArchive(file));
  assert.deepEqual(copy.state.adventureBook, state.adventureBook);
  assert.deepEqual(bookReferences(copy.state).find(entry => entry.kind === 'actor'), actor);
  assert.equal(fs.readFileSync(path.join(copy.assets, image), 'utf8'), 'fixture');
  assert.equal(campaigns.load(campaigns.create('Другой мир')).state.adventureBook, undefined);
});
