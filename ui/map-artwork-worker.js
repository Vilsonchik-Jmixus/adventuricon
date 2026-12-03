let bitmap, waiting = [], rendering = false;
async function load({ source, cached }) {
  try {
    const response = await fetch(source);
    if (!response.ok) throw new Error('Map image unavailable');
    const blob = await response.blob();
    if (/\.webp(?:\?|$)/i.test(source)) {
      const header = new Uint8Array(await blob.slice(12, 21).arrayBuffer());
      if (String.fromCharCode(...header.slice(0, 4)) === 'VP8X' && (header[8] & 2)) {
        self.postMessage({ kind: 'unavailable' });
        return;
      }
    }
    bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const longest = Math.max(width, height);
    const levels = [];
    const tiled = longest >= 3200;
    if (tiled && cached) {
      self.postMessage({ kind: 'ready' });
      return;
    }
    for (const size of [1024, 2048]) {
      if (longest <= size * 1.25) break;
      const scale = size / longest;
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      levels.push({ size, blob: await canvas.convertToBlob({ type: 'image/webp', quality: .92 }) });
    }
    self.postMessage({ kind: 'artwork', width, height, levels, tiled });
    if (!tiled) { bitmap.close(); bitmap = null; }
  } catch {
    bitmap?.close();
    bitmap = null;
    self.postMessage({ kind: 'unavailable' });
  }
}
async function drawTiles(tiles) {
  waiting = tiles;
  if (!bitmap || rendering) return;
  rendering = true;
  while (waiting.length) {
    const tile = waiting.shift();
    const { x, y, width, height, step } = tile;
    const ratio = Math.min(1, 512 / step);
    try {
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height);
      self.postMessage({ kind: 'tile', tile, blob: await canvas.convertToBlob({ type: 'image/webp', quality: .94 }) });
    } catch { self.postMessage({ kind: 'tile', tile }); }
  }
  rendering = false;
}
self.onmessage = ({ data }) => data.kind === 'view' ? drawTiles(data.tiles) : load(data);
