const fs = require('node:fs/promises');
const path = require('node:path');

function createThumbnails(nativeImage) {
  const cache = new Map();
  let queue = Promise.resolve();
  const maxBytes = 24 * 1024 * 1024;
  let total = 0;
  return file => {
    if (!/\.(?:png|jpe?g|webp)$/i.test(path.extname(file))) return null;
    if (cache.has(file)) {
      const current = cache.get(file);
      cache.delete(file);
      cache.set(file, current);
      return current.task;
    }
    const entry = { bytes: 0 };
    entry.task = queue.then(async () => {
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null;
        const image = nativeImage.createFromBuffer(await fs.readFile(file));
        if (image.isEmpty()) return null;
        const { width, height } = image.getSize();
        if (Math.max(width, height) <= 256) return null;
        const data = image.resize(width >= height ? { width: 256, quality: 'good' } : { height: 256, quality: 'good' }).toPNG();
        entry.bytes = data.length;
        total += data.length;
        return data;
      } catch { return null; }
      finally {
        entry.done = true;
        for (const [old, value] of cache) {
          if (cache.size <= 240 && total <= maxBytes) break;
          if (!value.done) continue;
          cache.delete(old);
          total -= value.bytes;
        }
      }
    });
    queue = entry.task.then(() => {});
    cache.set(file, entry);
    return entry.task;
  };
}
module.exports = { createThumbnails };
