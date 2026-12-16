const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const tar = require('tar');
const { initialState, migrateState } = require('./model.cjs');
const { prepareBundle, bundleMedia, mergeBundle, bundleState } = require('./asset-bundles.cjs');

const mainId = 'main';
const assetPattern = /^[a-f0-9-]+\.(?:png|jpg|jpeg|webp|gif|mp3|wav|ogg|m4a|mp4|webm|flac)$/i;
const profileId = /^(?:main|[a-f0-9-]{36})$/;
const megabyte = 1024 * 1024;
const tidyName = (name, fallback) => String(name ?? '').trim().slice(0, 100) || fallback;

function writeJSON(file, value, encode = JSON.stringify) {
  fs.writeFileSync(file + '.tmp', encode(value), 'utf8');
  fs.renameSync(file + '.tmp', file);
}

// Reducer snapshots share immutable collections so edits can reuse their serialized JSON.
const encoded = new WeakMap();
function cachedJSON(value, encode = JSON.stringify) {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (!encoded.has(value)) encoded.set(value, encode(value));
  return encoded.get(value);
}
function recordJSON(record, encode = (_, value) => cachedJSON(value)) {
  const fields = [];
  for (const [key, value] of Object.entries(record)) {
    const json = encode(key, value);
    if (json !== undefined) fields.push(JSON.stringify(key) + ':' + json);
  }
  return '{' + fields.join(',') + '}';
}
function encodeCampaign(state) {
  return recordJSON(state, (key, value) => {
    if (key === 'adventureBook' && value) return cachedJSON(value, book => recordJSON(book, (field, data) =>
      field === 'pages' && Array.isArray(data)
        ? cachedJSON(data, pages => '[' + pages.map(page => cachedJSON(page)).join(',') + ']')
        : cachedJSON(data)));
    if (key === 'battles' || key === 'boards') {
      return cachedJSON(value, entries => '[' + entries.map(entry => cachedJSON(entry, recordJSON)).join(',') + ']');
    }
    return cachedJSON(value, key === 'story' || key === 'music' ? recordJSON : JSON.stringify);
  });
}

function createCampaignStore(root, externalTrack = () => undefined) {
  const indexFile = path.join(root, 'campaigns.json');
  const defaults = { active: mainId, profiles: [{ id: mainId, name: 'Первая кампания' }] };
  let index = defaults;
  if (fs.existsSync(indexFile)) {
    try {
      const stored = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
      const profiles = stored.profiles.filter(entry => profileId.test(entry.id) && typeof entry.name === 'string');
      if (profiles.some(entry => entry.id === mainId)) {
        index = { profiles, active: profiles.some(entry => entry.id === stored.active) ? stored.active : mainId };
      }
    } catch (error) { console.warn('Не удалось прочитать список кампаний:', error.message); }
  }
  function paths(id) {
    if (!profileId.test(id)) throw new Error('Кампания не найдена');
    const directory = id === mainId ? root : path.join(root, 'campaigns', id);
    return { directory, assets: path.join(directory, 'assets'), file: path.join(directory, 'campaign.json') };
  }
  function load(id, recover = false) {
    if (!index.profiles.some(entry => entry.id === id)) throw new Error('Кампания не найдена');
    const result = paths(id);
    fs.mkdirSync(result.assets, { recursive: true });
    let state = initialState(), recovered = false;
    if (fs.existsSync(result.file)) {
      try {
        const saved = JSON.parse(fs.readFileSync(result.file, 'utf8'));
        state = migrateState(saved);
        if (saved.schema === 1 && !fs.existsSync(result.file + '.v1.bak')) fs.copyFileSync(result.file, result.file + '.v1.bak');
      } catch (error) {
        if (!recover) throw error;
        fs.copyFileSync(result.file, result.file + `.backup-${Date.now()}`);
        recovered = true;
      }
    } else if (id !== mainId) throw new Error('Файл кампании не найден');
    state.music.playing = false;
    return { ...result, state, recovered };
  }
  function save(next) {
    writeJSON(indexFile, next);
    index = next;
  }
  function register(id, name) {
    save({ active: index.active, profiles: [...index.profiles, { id, name: tidyName(name, 'Новая кампания') }] });
    return id;
  }
  function create(name) {
    const id = randomUUID(), target = paths(id);
    fs.mkdirSync(target.assets, { recursive: true });
    writeJSON(target.file, initialState());
    return register(id, name);
  }
  function select(id, recover = false) {
    const result = load(id, recover);
    save({ ...index, active: id });
    return result;
  }
  function rename(id, name) {
    if (!index.profiles.some(entry => entry.id === id)) throw new Error('Кампания не найдена');
    save({ ...index, profiles: index.profiles.map(entry => entry.id === id ? { ...entry, name: tidyName(name, entry.name) } : entry) });
  }
  async function exportArchive(destination, state, bundle) {
    const source = paths(index.active);
    const name = index.profiles.find(entry => entry.id === index.active).name;
    const directory = await fsp.mkdtemp(path.join(root, '.campaign-export-'));
    const output = destination + `.${randomUUID()}.tmp`;
    try {
      const manifest = { format: 1, name, ...(bundle && { type: 'bundle', boards: bundle.boards.length, battles: bundle.battles.length }) };
      await fsp.writeFile(path.join(directory, 'campaign.json'), encodeCampaign(state));
      await fsp.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));
      await fsp.mkdir(path.join(directory, 'assets'));
      const wanted = bundle && bundleMedia(bundle);
      const media = new Map((await fsp.readdir(source.assets, { withFileTypes: true }))
        .filter(entry => entry.isFile() && assetPattern.test(entry.name) && (!wanted || wanted.has(entry.name)))
        .map(entry => [`assets/${entry.name}`, path.join(source.assets, entry.name)]));
      for (const track of state.music.tracks) {
        if (wanted && !wanted.has(track.asset)) continue;
        const file = externalTrack(index.active, track.asset);
        if (file && !media.has(`assets/${track.asset}`)) {
          if (!(await fsp.stat(file).catch(() => null))?.isFile()) throw new Error(`Не найден файл трека «${track.title}»`);
          media.set(`assets/${track.asset}`, file);
        }
      }
      for (const [file, from] of media) {
        const to = path.join(directory, file);
        await fsp.link(from, to).catch(() => fsp.copyFile(from, to));
      }
      await tar.create({ cwd: directory, gzip: true, file: output, portable: true, strict: true }, ['campaign.json', 'manifest.json', ...media.keys()]);
      await fsp.rename(output, destination);
    } finally {
      await fsp.rm(output, { force: true });
      await fsp.rm(directory, { recursive: true, force: true });
    }
  }
  async function readArchive(file, target, type) {
      await fsp.mkdir(target.assets, { recursive: true });
      const seen = new Set();
      let invalid = false, bytes = 0;
      await tar.extract({ cwd: target.directory, file, strict: true, filter: (name, entry) => {
        const config = name === 'campaign.json' || name === 'manifest.json';
        const media = name.startsWith('assets/') && assetPattern.test(name.slice(7));
        bytes += entry.size;
        if (invalid || !['File', 'OldFile'].includes(entry.type) || (!config && !media) ||
            !Number.isSafeInteger(entry.size) || entry.size < 0 ||
            entry.size > (config ? 128 : 1024) * megabyte || bytes > 16 * 1024 * megabyte ||
            seen.size >= 10000 || seen.has(name.toLowerCase())) {
          invalid = true;
          return false;
        }
        seen.add(name.toLowerCase());
        return true;
      } });
      if (invalid) throw new Error('Архив содержит неподдерживаемые файлы');
      const manifest = JSON.parse(await fsp.readFile(path.join(target.directory, 'manifest.json'), 'utf8'));
      if (manifest.format !== 1 || (manifest.type ?? 'campaign') !== type) throw new Error('Неподдерживаемый тип архива');
      const state = migrateState(JSON.parse(await fsp.readFile(target.file, 'utf8'), (key, value) => {
        if ((key === 'id' || key.endsWith('Id')) && value != null && !/^[a-z0-9_-]{1,128}$/i.test(value)) {
          throw new Error('Архив содержит повреждённые идентификаторы');
        }
        return value;
      }));
      return { manifest, state };
  }
  async function importArchive(file) {
    const id = randomUUID(), target = paths(id);
    try {
      const { state, manifest } = await readArchive(file, target, 'campaign');
      writeJSON(target.file, state, encodeCampaign);
      await fsp.rm(path.join(target.directory, 'manifest.json'));
      return register(id, tidyName(manifest.name, 'Кампания') + ' · копия');
    } catch (error) {
      await fsp.rm(target.directory, { recursive: true, force: true });
      throw error;
    }
  }
  function exportBundle(destination, state, kind, ids) {
    const bundle = prepareBundle(state, kind, ids);
    return exportArchive(destination, bundleState(bundle), bundle);
  }
  async function importBundle(file, getState, install) {
    const destination = paths(index.active);
    const directory = await fsp.mkdtemp(path.join(root, '.bundle-import-'));
    const target = { directory, assets: path.join(directory, 'assets'), file: path.join(directory, 'campaign.json') };
    const media = new Map(), copied = [];
    try {
      const { state, manifest } = await readArchive(file, target, 'bundle');
      const count = (value, array) => Number.isInteger(value) && value >= 0 && value <= array.length;
      if (!count(manifest.boards, state.boards) || !count(manifest.battles, state.battles)) throw new Error('Список материалов повреждён');
      const bundle = { boards: state.boards.slice(0, manifest.boards), battles: state.battles.slice(0, manifest.battles),
        scenes: state.scenes, gallery: state.gallery, library: state.library, tracks: state.music.tracks,
        notes: state.story.notes, links: state.story.links };
      for (const asset of bundleMedia(bundle)) {
        if (typeof asset !== 'string' || !assetPattern.test(asset)) throw new Error('Имя файла в наборе повреждено');
        const name = randomUUID() + path.extname(asset);
        const to = path.join(destination.assets, name);
        await fsp.copyFile(path.join(target.assets, asset), to, fs.constants.COPYFILE_EXCL);
        copied.push(to);
        media.set(asset, name);
      }
      const next = mergeBundle(getState(), bundle, media);
      await install(next);
      return { maps: bundle.boards.length, scenes: bundle.scenes.length, actors: bundle.library.length };
    } catch (error) {
      await Promise.allSettled(copied.map(file => fsp.rm(file, { force: true })));
      throw error;
    } finally { await fsp.rm(directory, { recursive: true, force: true }); }
  }
  return { get index() { return index; }, load, select, create, rename, exportArchive, importArchive, exportBundle, importBundle };
}

module.exports = { createCampaignStore, writeJSON, encodeCampaign, assetPattern };
