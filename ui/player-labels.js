// Names and health use screen pixels. Measure in a single pass so the preview,
// the second monitor and the offscreen LAN window make the same layout choices.
function arrangePlayerLabels(viewport, world, layer) {
  if (!layer.childElementCount || !viewport.clientWidth) return;
  const view = viewport.getBoundingClientRect(), map = world.getBoundingClientRect();
  const scale = view.width / viewport.clientWidth; // The GM preview can itself be scaled.
  if (!scale) return;
  const left = Math.max(map.left, view.left) / scale + 3;
  const right = Math.min(map.right, view.right) / scale - 3;
  const top = Math.max(map.top, view.top) / scale + 3;
  const bottom = Math.min(map.bottom, view.bottom) / scale - 3;
  const occupied = [], labels = [];
  for (const token of layer.children) {
    const face = token.querySelector('.token-face');
    const box = face.getBoundingClientRect();
    const x = (box.left + box.right) / (2 * scale), y = (box.top + box.bottom) / (2 * scale);
    if (box.right / scale < left || box.left / scale > right || box.bottom / scale < top || box.top / scale > bottom) continue;
    const gap = token.matches('.active-turn, .next-turn') ? 5 - parseFloat(getComputedStyle(face, '::after').top) : 6;
    const bounds = { left: box.left / scale - gap, right: box.right / scale + gap,
      top: box.top / scale - gap, bottom: box.bottom / scale + gap };
    occupied.push(bounds);
    for (const node of face.querySelectorAll('.token-overhead, .token-caption')) {
      if (!node.offsetHeight) continue;
      labels.push({ node, x, y, bounds, width: node.offsetWidth, height: node.offsetHeight,
        name: node.classList.contains('token-overhead') });
    }
  }
  for (const { node, x, y, bounds, width, height, name } of labels) {
    const mid = x - width / 2;
    const above = bounds.top - height, below = bounds.bottom;
    const first = name ? above : below, second = name ? below : above;
    const side = y - height / 2;
    // Move sideways before switching sides of a portrait. Fall back to the
    // least obstructed position if there is no completely free space.
    const candidates = [[mid, first], [mid + width * .4, first], [mid - width * .4, first],
      [mid, second], [bounds.right, side], [bounds.left - width, side],
      [mid, above - height - 4], [mid, below + height + 4]];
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
    node.style.setProperty('--caption-shift', `translate(${best.left - mid}px, ${best.top - y}px)`);
    occupied.push({ left: best.left - 3, right: best.right + 3, top: best.top - 3, bottom: best.bottom + 3 });
  }
}
