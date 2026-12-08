const fs = require('node:fs');
const path = require('node:path');
const { writeJSON } = require('./campaigns.cjs');

const bitrates = [128, 192, 320];
const musicModes = ['library', 'folder', 'copy'];
const modes = ['window', 'fullscreen'];
const combatDensities = ['fit', 'compact', 'normal', 'large'];
const mp3Name = /^[a-f0-9-]{36}\.mp3$/i;
const absolute = value => typeof value === 'string' && path.isAbsolute(value);
const bitrate = value => bitrates.includes(value) ? value : 192;

function normalize(value = {}) {
  const bounds = value.bounds;
  return {
    startMode: modes.includes(value.startMode) ? value.startMode : 'window',
    combatDensity: combatDensities.includes(value.combatDensity) ? value.combatDensity : 'normal',
    hideNewTokens: value.hideNewTokens !== false,
    randomTokenFrames: value.randomTokenFrames !== false,
    bitrate: bitrate(value.bitrate),
    musicMode: musicModes.includes(value.musicMode) ? value.musicMode : 'library',
    musicFolder: absolute(value.musicFolder) ? value.musicFolder : null,
    bounds: bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isInteger) ? bounds : null,
  };
}

function read(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) ?? fallback; }
  catch { return fallback; }
}

function createDesktopSettings(root) {
  const settingsFile = path.join(root, 'desktop-settings.json');
  const externalFile = path.join(root, 'external-mp3.json');
  let values = normalize(read(settingsFile, {}));
  const loaded = read(externalFile, {});
  let external = new Map(Object.entries(loaded).filter(([key, file]) =>
    /^(main|[a-f0-9-]{36}):[a-f0-9-]{36}\.mp3$/i.test(key) && absolute(file) && /\.mp3$/i.test(file)));
  return {
    get values() { return values; },
    save(patch) {
      const next = normalize({ ...values, ...patch });
      if (JSON.stringify(next) === JSON.stringify(values)) return;
      writeJSON(settingsFile, next);
      values = next;
    },
    track(campaignId, asset) {
      return external.get(campaignId + ':' + asset);
    },
    setTrack(campaignId, asset, file) {
      if (!mp3Name.test(asset)) throw new Error('Неверное имя MP3');
      const next = new Map(external);
      const key = campaignId + ':' + asset;
      if (file) next.set(key, file);
      else next.delete(key);
      writeJSON(externalFile, Object.fromEntries(next));
      external = next;
    },
  };
}

function exportedName(title, asset) {
  const safe = String(title || 'Трек').replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim().slice(0, 80);
  return `${safe || 'Трек'} — ${asset.slice(0, 8)}.mp3`;
}

module.exports = { createDesktopSettings, modes, combatDensities, musicModes, bitrate, exportedName };
