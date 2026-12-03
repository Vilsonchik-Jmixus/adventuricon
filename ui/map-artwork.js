function createMapArtwork(image, layer, redraw) {
  const records = new Map(), tiles = new Map(), attached = new Map(), failed = new Set();
  let source, record, worker, ready = false, initial = false, detail = Infinity, idle;
  let view, target = new Map(), activeKey;
  const needsTiles = () => record?.tiled && detail > 2400 && !failed.has(source);

  function display() {
    if (!source || initial) return;
    const level = needsTiles() ? record.levels.at(-1) : record?.levels.find(entry => entry.size >= detail);
    const url = level?.url ?? source;
    if (image.getAttribute('src') !== url) image.src = url;
  }
  function clearTiles() {
    for (const tile of tiles.values()) URL.revokeObjectURL(tile.url);
    tiles.clear();
    target.clear();
    attached.clear();
    layer.replaceChildren();
    activeKey = undefined;
  }
  function stopWorker() {
    clearTimeout(idle);
    idle = undefined;
    worker?.terminate();
    worker = undefined;
    initial = ready = false;
  }
  function cacheMap(data) {
    record = { width: data.width, height: data.height, tiled: data.tiled,
      levels: data.levels.map(({ size, blob }) => ({ size, url: URL.createObjectURL(blob) })) };
    records.set(source, record);
    if (records.size > 3) {
      const [old, entry] = records.entries().next().value;
      records.delete(old);
      for (const level of entry.levels) URL.revokeObjectURL(level.url);
    }
  }
  function attachTile(tile, url) {
    let node = attached.get(tile.id);
    if (!node) {
      node = document.createElement('img');
      node.alt = '';
      node.src = url;
      node.draggable = false;
      attached.set(tile.id, node);
      layer.append(node);
    }
    node.style.left = tile.x * view.zoom + 'px';
    node.style.top = tile.y * view.zoom + 'px';
    node.style.width = tile.width * view.zoom + 'px';
    node.style.height = tile.height * view.zoom + 'px';
  }
  function start(cached) {
    if (worker || failed.has(source)) return;
    try { worker = new Worker('map-artwork-worker.js'); }
    catch { failed.add(source); display(); return; }
    const running = worker;
    initial = !cached;
    const fallback = () => {
      if (worker !== running) return;
      failed.add(source);
      stopWorker();
      clearTiles();
      display();
    };
    worker.onerror = fallback;
    worker.onmessage = ({ data }) => {
      if (worker !== running) return;
      if (data.kind === 'unavailable') return fallback();
      if (data.kind === 'artwork' || data.kind === 'ready') {
        initial = false;
        if (data.kind === 'artwork') cacheMap(data);
        ready = record.tiled;
        if (!ready) stopWorker();
        display();
        redraw();
        renderTiles();
        return;
      }
      if (data.kind !== 'tile' || !data.blob) return;
      const { tile, blob } = data;
      const request = target.get(tile.id);
      if (!request || tiles.has(tile.id)) return;
      const url = URL.createObjectURL(blob);
      tiles.set(tile.id, { url });
      while (tiles.size > 100) {
        const unused = [...tiles.keys()].find(id => !target.has(id));
        if (!unused) break;
        URL.revokeObjectURL(tiles.get(unused).url);
        tiles.delete(unused);
      }
      attachTile(request, url);
    };
    worker.postMessage({ source, cached });
  }
  function renderTiles() {
    if (!needsTiles() || !view || initial) {
      if (attached.size) {
        attached.clear();
        layer.replaceChildren();
      }
      if (ready && activeKey) worker.postMessage({ kind: 'view', tiles: [] });
      target.clear();
      activeKey = undefined;
      if (ready && !idle) idle = setTimeout(stopWorker, 7000);
      return;
    }
    clearTimeout(idle);
    idle = undefined;
    if (!worker) start(true);
    if (!ready) return;
    const { width, height } = record;
    const ratio = detail / Math.max(width, height);
    const step = Math.min(4096, 512 * Math.max(1, 2 ** Math.floor(Math.log2(1 / ratio))));
    const left = Math.max(0, Math.floor(view.left / step) * step);
    const top = Math.max(0, Math.floor(view.top / step) * step);
    const right = Math.min(width, Math.ceil(view.right / step) * step);
    const bottom = Math.min(height, Math.ceil(view.bottom / step) * step);
    const key = [step, left, top, right, bottom, view.zoom].join(':');
    if (key === activeKey) return;
    activeKey = key;
    target = new Map();
    for (let y = top; y < bottom; y += step) for (let x = left; x < right; x += step) {
      const id = [step, x, y].join(':');
      target.set(id, { id, x, y, width: Math.min(width - x, step), height: Math.min(height - y, step), step });
    }
    if (target.size > 90) target.clear();
    for (const [id, node] of attached) {
      if (target.has(id)) continue;
      node.remove();
      attached.delete(id);
    }
    const missing = [];
    for (const tile of target.values()) {
      const cached = tiles.get(tile.id);
      if (cached) attachTile(tile, cached.url);
      else missing.push(tile);
    }
    worker.postMessage({ kind: 'view', tiles: missing });
  }
  return {
    setSource(next, wanted) {
      if (source === next) return;
      stopWorker();
      clearTiles();
      view = undefined;
      detail = wanted;
      source = next;
      record = records.get(source);
      image.removeAttribute('src');
      image.hidden = !next;
      if (!source) return;
      if (record) {
        records.delete(source);
        records.set(source, record);
      } else if (typeof Worker === 'function' && /\.(?:png|jpe?g|webp)(?:\?|$)/i.test(source)) start(false);
      display();
    },
    setViewport(detailWanted, bounds) {
      detail = detailWanted;
      view = bounds;
      display();
      renderTiles();
    },
    size() {
      if (record) return record;
      if (image.complete && image.naturalWidth) return { width: image.naturalWidth, height: image.naturalHeight };
      return null;
    },
  };
}
