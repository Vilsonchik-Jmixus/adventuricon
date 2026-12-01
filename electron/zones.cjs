const { randomUUID } = require('node:crypto');
const { tokenCenter } = require('../ui/map-geometry.js');
const { pads } = require('../ui/sound-library.js');

const zoneSounds = pads.filter(([, , loop]) => !loop);
const soundIds = new Set(zoneSounds.map(([id]) => id));
const coordinate = value => Math.min(512000, Math.max(0, Math.round(value)));
function readZone(value) {
  const { x, y, width, height } = value ?? {};
  if (![x, y, width, height].every(Number.isFinite)) return null;
  const left = coordinate(x), top = coordinate(y);
  const right = coordinate(x + width), bottom = coordinate(y + height);
  if (right - left < 2 || bottom - top < 2) return null;
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 100) : '';
  const message = typeof value.message === 'string' ? value.message.trim().slice(0, 600) : '';
  return {
    id: typeof value.id === 'string' && /^[a-f0-9-]{36}$/.test(value.id) ? value.id : randomUUID(),
    x: left, y: top, width: right - left, height: bottom - top,
    title: title || 'Зона', message, sound: soundIds.has(value.sound) ? value.sound : null,
    doorId: typeof value.doorId === 'string' ? value.doorId.slice(0, 50) : null,
    once: value.once !== false, fired: value.once !== false && value.fired === true
  };
}
const inside = (p, z) => p.x >= z.x && p.x < z.x + z.width && p.y >= z.y && p.y < z.y + z.height;
function enters(from, to, zone) {
  if (inside(from, zone)) return false;
  if (inside(to, zone)) return true;
  let low = 0, high = 1;
  for (const [start, end, min, max] of [
    [from.x, to.x, zone.x, zone.x + zone.width],
    [from.y, to.y, zone.y, zone.y + zone.height]
  ]) {
    if (start === end) {
      if (start < min || start >= max) return false;
      continue;
    }
    const first = (min - start) / (end - start), last = (max - start) / (end - start);
    low = Math.max(low, Math.min(first, last));
    high = Math.min(high, Math.max(first, last));
    if (high <= low) return false;
  }
  return true;
}
function zoneEntries(board, token, destination, waypoints, size) {
  if (token.hidden || !board.zones.length) return [];
  const route = [token, ...waypoints, destination].map(cell => tokenCenter(board.map, { ...cell, size }));
  const stops = route.slice(1);
  return board.zones.filter(zone => !zone.fired && stops.some((end, i) => enters(route[i], end, zone)));
}
module.exports = { readZone, zoneEntries, zoneSounds };
