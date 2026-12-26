// Names and health use screen pixels. Measure in a single pass so the preview,
// the second monitor and the offscreen LAN window make the same layout choices.
function arrangePlayerLabels(viewport, world, layer, masterScale) {
  if (!layer.childElementCount || !viewport.clientWidth) return;
  const view = viewport.getBoundingClientRect(), map = world.getBoundingClientRect();
  const master = masterScale !== undefined;
  // The GM labels rotate with the face but scale with the map. Projector
  // labels use display pixels, including in the scaled-down preview.
  const scale = master ? masterScale : view.width / viewport.clientWidth;
  if (!scale) return;
  const left = Math.max(map.left, view.left) / scale + 3;
  const right = Math.min(map.right, view.right) / scale - 3;
  const top = Math.max(map.top, view.top) / scale + 3;
  const bottom = Math.min(map.bottom, view.bottom) / scale - 3;
  const occupied = [], labels = [];
  if (master) {
    for (const mark of world.querySelectorAll('#map-note-pins button, #map-note-pins button span, #map-sounds button')) {
      const box = mark.getBoundingClientRect();
      if (box.width && box.height) occupied.push({ left: box.left / scale, right: box.right / scale,
        top: box.top / scale, bottom: box.bottom / scale });
    }
  }
  for (const token of layer.children) {
    const face = token.querySelector('.token-face');
    const box = face.getBoundingClientRect();
    const x = (box.left + box.right) / (2 * scale), y = (box.top + box.bottom) / (2 * scale);
    if (box.right / scale < left || box.left / scale > right || box.bottom / scale < top || box.top / scale > bottom) continue;
    const gap = token.matches('.active-turn, .next-turn') ? 5 - parseFloat(getComputedStyle(face, '::after').top) : master ? 3 : 6;
    const bounds = { left: box.left / scale - gap, right: box.right / scale + gap,
      top: box.top / scale - gap, bottom: box.bottom / scale + gap };
    occupied.push(bounds);
    for (const node of face.querySelectorAll('.token-overhead, .token-caption')) {
      if (!node.offsetHeight) continue;
      labels.push({ node, x, y, bounds, width: node.offsetWidth, height: node.offsetHeight,
        name: node.classList.contains('token-overhead') });
    }
  }
  // Keep the names above a row of adjacent characters. Place secondary HP
  // captions only after every name has reserved its space.
  if (master) labels.sort((a, b) => Number(b.name) - Number(a.name));
  for (const { node, x, y, bounds, width, height, name } of labels) {
    const mid = x - width / 2;
    const above = bounds.top - height, below = bounds.bottom;
    const first = name ? above : below, second = name ? below : above;
    const side = y - height / 2;
    // Move sideways before switching sides of a portrait. Fall back to the
    // least obstructed position if there is no completely free space.
    const tier = first + (name ? -1 : 1) * (height + 4);
    const candidates = master
      ? [[mid, first], [mid + width * .36, first], [mid - width * .36, first],
        [mid, tier], [mid + width * .36, tier], [mid - width * .36, tier],
        [bounds.right, side], [bounds.left - width, side], [mid, second],
        [mid + width, first], [mid - width, first], [mid, second + (name ? 1 : -1) * (height + 4)]]
      : [[mid, first], [mid + width * .4, first], [mid - width * .4, first],
        [mid, second], [bounds.right, side], [bounds.left - width, side],
        [mid, above - height - 4], [mid, below + height + 4]];
    if (master && !name && below + height > bottom) {
      // The bottom of a scrolled map may leave no room below an entire
      // rank of heroes. Also try diagonally above the adjacent nameplates.
      const band = above - height - 12;
      candidates.push([mid + width * .6, band], [mid - width * .6, band],
        [mid + width, band], [mid - width, band]);
    }
    let best, least = Infinity;
    for (const [cx, cy] of candidates) {
      const l = Math.max(left, Math.min(cx, right - width));
      const t = Math.max(top, Math.min(cy, bottom - height));
      const r = l + width, b = t + height;
      let overlap = 0;
      for (const rect of occupied) {
        if (r <= rect.left || l >= rect.right || b <= rect.top || t >= rect.bottom) continue;
        overlap += (Math.min(r, rect.right) - Math.max(l, rect.left)) * (Math.min(b, rect.bottom) - Math.max(t, rect.top));
        if (overlap >= least) break;
      }
      if (overlap < least) {
        best = { left: l, top: t, right: r, bottom: b };
        least = overlap;
      }
      if (!overlap) break;
    }
    const offset = `translate(${(best.left - mid).toFixed(2)}px, ${(best.top - y).toFixed(2)}px)`;
    if (node.style.getPropertyValue('--caption-shift') !== offset) node.style.setProperty('--caption-shift', offset);
    occupied.push({ left: best.left - 3, right: best.right + 3, top: best.top - 3, bottom: best.bottom + 3 });
  }
}
