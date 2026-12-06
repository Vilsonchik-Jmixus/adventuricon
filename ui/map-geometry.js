const MapGeometry = (() => {
  function orientedSize(width, height, rotation) {
    return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
  }
  function project({ width, height, rotation, viewportWidth, viewportHeight, mode }) {
    const oriented = orientedSize(width, height, rotation);
    const fit = mode !== 'follow';
    const x = viewportWidth / oriented.width;
    const y = viewportHeight / oriented.height;
    const sx = !fit ? 1 : mode === 'fill' ? x : Math.min(x, y);
    const sy = !fit ? 1 : mode === 'fill' ? y : Math.min(x, y);
    const left = fit ? (viewportWidth - oriented.width * sx) / 2 : 0;
    const top = fit ? (viewportHeight - oriented.height * sy) / 2 : 0;
    const rotations = {
      0: [1, 0, 0, 1, 0, 0],
      90: [0, 1, -1, 0, height, 0],
      180: [-1, 0, 0, -1, width, height],
      270: [0, -1, 1, 0, 0, width]
    };
    const [a, b, c, d, dx, dy] = rotations[rotation] ?? rotations[0];
    const matrix = [a * sx, b * sy, c * sx, d * sy, left + dx * sx, top + dy * sy];
    return { matrix, width: fit ? viewportWidth : oriented.width, height: fit ? viewportHeight : oriented.height };
  }
  function inverse([a, b, c, d, dx, dy], x, y) {
    const det = a * d - b * c;
    return { x: (d * (x - dx) - c * (y - dy)) / det, y: (a * (y - dy) - b * (x - dx)) / det };
  }
  function transform([a, b, c, d, dx, dy], x, y) {
    return { x: a * x + c * y + dx, y: b * x + d * y + dy };
  }
  const epsilon = 0.000001;
  const delta = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const wallLists = new WeakMap();
  const wallChunks = new WeakMap();
  const chunkSize = 512;
  function blockingWalls(terrain) {
    let walls = wallLists.get(terrain);
    if (!walls) {
      walls = terrain.filter(wall => wall.kind === 'wall' || wall.kind === 'window' || (wall.kind === 'door' && !wall.open));
      wallLists.set(terrain, walls);
    }
    return walls;
  }
  function localWalls(walls, left, top, right, bottom) {
    if (walls.length < 24) return walls;
    const x1 = Math.floor(left / chunkSize), x2 = Math.floor(right / chunkSize);
    const y1 = Math.floor(top / chunkSize), y2 = Math.floor(bottom / chunkSize);
    if ((x2 - x1 + 1) * (y2 - y1 + 1) > 400) return walls;
    let index = wallChunks.get(walls);
    if (!index) {
      index = { chunks: new Map(), overflow: [] };
      for (const wall of walls) {
        const x1 = Math.floor(Math.min(wall.a.x, wall.b.x) / chunkSize), x2 = Math.floor(Math.max(wall.a.x, wall.b.x) / chunkSize);
        const y1 = Math.floor(Math.min(wall.a.y, wall.b.y) / chunkSize), y2 = Math.floor(Math.max(wall.a.y, wall.b.y) / chunkSize);
        if ((x2 - x1 + 1) * (y2 - y1 + 1) > 96) { index.overflow.push(wall); continue; }
        for (let x = x1; x <= x2; x++) {
          for (let y = y1; y <= y2; y++) {
            const key = x + ',' + y;
            if (!index.chunks.has(key)) index.chunks.set(key, []);
            index.chunks.get(key).push(wall);
          }
        }
      }
      wallChunks.set(walls, index);
    }
    const found = new Set(index.overflow);
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) {
      for (const wall of index.chunks.get(x + ',' + y) ?? []) found.add(wall);
    }
    return [...found];
  }
  const gridTypes = { square: 'Квадраты', 'hex-point': 'Соты · вершиной вверх', 'hex-flat': 'Соты · гранью вверх', free: 'Без сетки' };
  const isHex = map => map?.gridType === 'hex-point' || map?.gridType === 'hex-flat';
  const gridGeometry = map => [map.grid, map.offsetX, map.offsetY, map.gridType ?? 'square', !!map.gridEven].join(':');
  const stagger = (n, parity) => Math.floor((n + parity) / 2);
  function hexAxes(map, col, row) {
    return map.gridType === 'hex-flat' ? [row, col] : [col, row];
  }
  function cellCenter(map, col, row) {
    if (isHex(map)) {
      const [u, v] = hexAxes(map, col, row);
      const step = map.grid * Math.sqrt(3) / 2;
      const across = (u + .5 + ((v + Number(!!map.gridEven)) & 1) * .5) * map.grid;
      const down = v * step + map.grid / Math.sqrt(3);
      const [x, y] = hexAxes(map, across, down);
      return { x: map.offsetX + x, y: map.offsetY + y };
    }
    return { x: map.offsetX + (col + .5) * map.grid, y: map.offsetY + (row + .5) * map.grid };
  }
  const bounded = (value, min = 0) => Math.min(2000, Math.max(min, value));
  function cellAt(map, x, y, snap = true) {
    const dx = x - map.offsetX, dy = y - map.offsetY;
    if (isHex(map)) {
      const [u, v] = hexAxes(map, dx, dy);
      const parity = Number(!!map.gridEven);
      const r = (v - map.grid / Math.sqrt(3)) / (map.grid * Math.sqrt(3) / 2);
      const q = u / map.grid - .5 - parity * .5 - r / 2;
      const s = -q - r;
      let a = Math.round(q), b = Math.round(r);
      if (Math.abs(q - a) > Math.max(Math.abs(r - b), Math.abs(s - Math.round(s)))) a = -b - Math.round(s);
      else if (Math.abs(r - b) > Math.abs(s - Math.round(s))) b = -a - Math.round(s);
      const [col, row] = hexAxes(map, a + stagger(b, parity), b);
      return { col: snap ? bounded(col) : col, row: snap ? bounded(row) : row };
    }
    if (map.gridType === 'free' && snap) {
      return { col: bounded(Math.round((dx / map.grid - .5) * 10000) / 10000, -.5),
        row: bounded(Math.round((dy / map.grid - .5) * 10000) / 10000, -.5) };
    }
    const col = Math.floor(dx / map.grid), row = Math.floor(dy / map.grid);
    return { col: snap ? bounded(col) : col, row: snap ? bounded(row) : row };
  }
  function validCell(cell, map) {
    return !!cell && [cell.col, cell.row].every(n => map?.gridType === 'free'
      ? Number.isFinite(n) && n >= -.5 && n <= 2000 : Number.isInteger(n) && n >= 0 && n <= 2000);
  }
  function footprintsOverlap(a, b, map) {
    const as = Math.max(1, a.size ?? 1), bs = Math.max(1, b.size ?? 1);
    if (isHex(map)) return (as === 1 && bs === 1) ? a.col === b.col && a.row === b.row : hexDistance(a, b, map) < (as + bs) / 2;
    if (map?.gridType === 'free') return Math.hypot(a.col - b.col, a.row - b.row) < (as + bs) / 2 - epsilon;
    return a.col < b.col + bs && b.col < a.col + as && a.row < b.row + bs && b.row < a.row + as;
  }
  function tokenCenter(map, { col, row, size = 1 }) {
    const shift = isHex(map) || map.gridType === 'free' ? 0 : (Math.max(1, size) - 1) / 2;
    return cellCenter(map, col + shift, row + shift);
  }
  function hexDistance(a, b, map) {
    const [u, v] = hexAxes(map, a.col, a.row), [x, y] = hexAxes(map, b.col, b.row);
    const parity = Number(!!map.gridEven);
    const da = x - stagger(y, parity) - u + stagger(v, parity), db = y - v;
    return Math.max(Math.abs(da), Math.abs(db), Math.abs(da + db));
  }
  function routeLegs(cells, alternating, map) {
    if (isHex(map)) return cells.slice(1).map((cell, index) => 5 * hexDistance(cells[index], cell, map));
    if (map?.gridType === 'free') return cells.slice(1).map((cell, index) =>
      5 * Math.hypot(cell.col - cells[index].col, cell.row - cells[index].row));
    let straight = 0, diagonal = 0;
    let previous = 0;
    const legs = [];
    for (let i = 1; i < cells.length; i++) {
      const x = Math.abs(cells[i].col - cells[i - 1].col), y = Math.abs(cells[i].row - cells[i - 1].row);
      diagonal += Math.min(x, y);
      straight += Math.abs(x - y);
      const total = 5 * (straight + diagonal + (alternating ? Math.floor(diagonal / 2) : 0));
      legs.push(total - previous);
      previous = total;
    }
    return legs;
  }
  const routeDistance = (cells, alternating = false, map) => routeLegs(cells, alternating, map).reduce((sum, leg) => sum + leg, 0);
  function zoneSpan(from, to, zone) {
    let start = 0, end = 1;
    for (const [a, b, low, high] of [[from.x, to.x, zone.x, zone.x + zone.width], [from.y, to.y, zone.y, zone.y + zone.height]]) {
      if (a === b) {
        if (a < low || a >= high) return null;
        continue;
      }
      const first = (low - a) / (b - a), last = (high - a) / (b - a);
      start = Math.max(start, Math.min(first, last));
      end = Math.min(end, Math.max(first, last));
      if (end <= start) return null;
    }
    return { start, end };
  }
  function movementCost(map, cells, zones = [], size = 1) {
    const legs = routeLegs(cells, map.diagonals === 'alternating', map);
    const difficult = zones.filter(zone => zone.cost > 1);
    if (!difficult.length) return legs.reduce((sum, length) => sum + length, 0);
    const points = cells.map(cell => tokenCenter(map, { ...cell, size }));
    return legs.reduce((sum, length, index) => {
      if (!length) return sum;
      const coverage = difficult.flatMap(zone => {
        const span = zoneSpan(points[index], points[index + 1], zone);
        return span ? [{ ...span, cost: zone.cost }] : [];
      });
      if (!coverage.length) return sum + length;
      const cuts = [...new Set([0, 1, ...coverage.flatMap(span => [span.start, span.end])])].sort((a, b) => a - b);
      let factor = 0;
      for (let i = 1; i < cuts.length; i++) {
        const center = (cuts[i - 1] + cuts[i]) / 2;
        const cost = Math.max(1, ...coverage.filter(span => span.start <= center && span.end > center).map(span => span.cost));
        factor += cost * (cuts[i] - cuts[i - 1]);
      }
      return sum + length * factor;
    }, 0);
  }
  function hexCorners(map, center) {
    const start = map.gridType === 'hex-flat' ? 0 : Math.PI / 6;
    const radius = map.grid / Math.sqrt(3);
    return Array.from({ length: 6 }, (_, index) => {
      const angle = start + index * Math.PI / 3;
      return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
    });
  }
  function gridTile(map, zoom = 1) {
    const g = map.grid, step = g * Math.sqrt(3) / 2;
    const [w, h] = hexAxes(map, g, step * 2);
    const offsets = { ...map, offsetX: 0, offsetY: 0 };
    let lines = '';
    for (let row = -2; row <= 3; row++) for (let col = -2; col <= 3; col++) {
      const points = hexCorners(map, cellCenter(offsets, col, row));
      lines += points.map(({ x, y }, i) => (i ? 'L' : 'M') + x.toFixed(3) + ',' + y.toFixed(3)).join('') + 'Z';
    }
    const color = /^#[a-f0-9]{6}$/i.test(map.color) ? map.color : '#d8e6e0';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h +
      '"><path d="' + lines + '" fill="none" stroke="' + color + '" stroke-width="' + (1 / Math.max(zoom, .1)) + '"/></svg>';
    return { image: 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")', size: w * zoom + 'px ' + h * zoom + 'px' };
  }
  function applyGrid(world, map, zoom, preview = false) {
    for (const [name, value] of Object.entries({ size: map.grid * zoom + 'px', x: map.offsetX * zoom + 'px',
      y: map.offsetY * zoom + 'px', color: map.color, opacity: preview ? Math.max(.4, map.opacity) : map.visible ? map.opacity : 0 })) {
      world.style.setProperty('--grid-' + name, value);
    }
    const layer = world.querySelector('.map-grid');
    if (!layer) return;
    const key = [map.gridType, map.gridEven, map.grid, map.color, zoom].join(':');
    if (layer.dataset.gridKey === key) return;
    layer.dataset.gridKey = key;
    if (isHex(map)) {
      const tile = gridTile(map, zoom);
      layer.style.backgroundImage = tile.image;
      layer.style.backgroundSize = tile.size;
    } else {
      layer.style.backgroundImage = map.gridType === 'free' ? 'none' : '';
      layer.style.backgroundSize = '';
    }
  }
  function cellsInBox(map, left, top, right, bottom, limit = 16000) {
    const corners = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => cellAt(map, x, y, false));
    const col1 = Math.max(0, Math.min(...corners.map(cell => cell.col)) - 1);
    const row1 = Math.max(0, Math.min(...corners.map(cell => cell.row)) - 1);
    const col2 = Math.min(2000, Math.max(...corners.map(cell => cell.col)) + 1);
    const row2 = Math.min(2000, Math.max(...corners.map(cell => cell.row)) + 1);
    if ((row2 - row1 + 1) * (col2 - col1 + 1) > limit) return [];
    const cells = [];
    for (let row = row1; row <= row2; row++) for (let col = col1; col <= col2; col++) cells.push({ col, row });
    return cells;
  }
  function groupMove(map, walls, tokens, ids, anchorId, destination) {
    const occupied = new Map(tokens.map(token => [token.combatantId, token]));
    const anchor = occupied.get(anchorId);
    if (!anchor || !ids.has(anchorId) || !validCell(destination, map)) return [];
    const from = cellCenter(map, anchor.col, anchor.row);
    const to = cellCenter(map, destination.col, destination.row);
    const dx = to.x - from.x, dy = to.y - from.y;
    if (!dx && !dy) return [];
    const order = tokens.filter(token => ids.has(token.combatantId)).map(token => {
      const point = cellCenter(map, token.col, token.row);
      return { token, point, projection: point.x * dx + point.y * dy };
    }).sort((a, b) => b.projection - a.projection);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2 / map.grid));
    const free = map.gridType === 'free';
    const precise = value => Math.round(value * 1e4) / 1e4;
    const same = (token, cell) => token.col === cell.col && token.row === cell.row;
    return order.map(({ token, point }) => {
      const cellAtStep = step => free ? {
        col: precise(token.col + dx * step / steps / map.grid),
        row: precise(token.row + dy * step / steps / map.grid)
      } : cellAt(map, point.x + dx * step / steps, point.y + dy * step / steps, false);
      const reachable = cell => validCell(cell, map) && (same(token, cell) || !routeBlocked(map, walls, [token, cell], token.size));
      let step = steps, cell = cellAtStep(step);
      if (!reachable(cell)) {
        let low = 0, high = steps;
        while (high - low > 1) {
          const middle = Math.floor((high + low) / 2);
          if (reachable(cellAtStep(middle))) low = middle;
          else high = middle;
        }
        step = low;
        cell = step ? cellAtStep(step) : token;
      }
      occupied.delete(token.combatantId);
      while (step > 0 && (!reachable(cell) ||
        [...occupied.values()].some(other => footprintsOverlap({ ...cell, size: token.size }, other, map)))) {
        cell = --step ? cellAtStep(step) : token;
      }
      const placement = { col: cell.col, row: cell.row };
      occupied.set(token.combatantId, { ...placement, size: token.size });
      return { id: token.combatantId, ...placement, blocked: step < steps };
    });
  }
  function routeBlocked(map, walls, cells, size = 1) {
    if (walls.length === 0) return false;
    const points = cells.map(cell => tokenCenter(map, { ...cell, size }));
    if (size <= 1) return points.slice(1).some((point, i) => {
      const from = points[i];
      return blocked(localWalls(walls, Math.min(from.x, point.x), Math.min(from.y, point.y),
        Math.max(from.x, point.x), Math.max(from.y, point.y)), from, point);
    });
    const half = map.grid * size / 2 - 0.01;
    return points.slice(1).some((to, i) => {
      const from = points[i];
      return localWalls(walls, Math.min(from.x, to.x) - half, Math.min(from.y, to.y) - half,
        Math.max(from.x, to.x) + half, Math.max(from.y, to.y) + half).some(({ a, b }) => {
        // Separating axes for the wall segment and the square swept along this leg.
        const axes = [[1, 0], [0, 1], [from.y - to.y, to.x - from.x], [a.y - b.y, b.x - a.x]];
        return axes.every(([x, y]) => {
          const start = from.x * x + from.y * y, end = to.x * x + to.y * y;
          const first = a.x * x + a.y * y, last = b.x * x + b.y * y;
          const padding = half * (Math.abs(x) + Math.abs(y));
          return Math.min(first, last) <= Math.max(start, end) + padding &&
            Math.max(first, last) >= Math.min(start, end) - padding;
        });
      });
    });
  }
  function hit(originX, originY, rayX, rayY, { a, b }) {
    const edgeX = b.x - a.x, edgeY = b.y - a.y;
    const sideX = a.x - originX, sideY = a.y - originY;
    const det = rayX * edgeY - rayY * edgeX;
    if (Math.abs(det) < epsilon) {
      if (Math.abs(sideX * rayY - sideY * rayX) >= epsilon) return Infinity;
      const lengthSquared = rayX * rayX + rayY * rayY;
      const first = (sideX * rayX + sideY * rayY) / lengthSquared;
      const second = ((b.x - originX) * rayX + (b.y - originY) * rayY) / lengthSquared;
      return Math.max(first, second) > epsilon ? Math.max(Math.min(first, second), epsilon) : Infinity;
    }
    const alongEdge = (sideX * rayY - sideY * rayX) / det;
    const alongRay = (sideX * edgeY - sideY * edgeX) / det;
    return alongEdge >= -epsilon && alongEdge <= 1 + epsilon && alongRay > epsilon ? alongRay : Infinity;
  }
  function blocked(walls, from, to) {
    if (from.x === to.x && from.y === to.y) return false;
    const rayX = to.x - from.x, rayY = to.y - from.y;
    return walls.some(wall => hit(from.x, from.y, rayX, rayY, wall) <= 1 + epsilon);
  }
  function distanceToSegment(point, a, b) {
    const edge = delta(a, b), offset = delta(a, point);
    const lengthSquared = edge.x ** 2 + edge.y ** 2;
    const t = lengthSquared ? Math.max(0, Math.min(1, (offset.x * edge.x + offset.y * edge.y) / lengthSquared)) : 0;
    return distance(point, { x: a.x + t * edge.x, y: a.y + t * edge.y });
  }
  const sameWalls = (a, b) => a === b || a?.length === b.length &&
    b.every((wall, index) => {
      const previous = a[index];
      return previous === wall || previous.kind === wall.kind &&
        previous.a.x === wall.a.x && previous.a.y === wall.a.y &&
        previous.b.x === wall.b.x && previous.b.y === wall.b.y;
    });
  function nearbySightWalls(origin, radius, walls, windowRange) {
    return localWalls(walls, origin.x - radius, origin.y - radius, origin.x + radius, origin.y + radius).filter(wall => {
      const distance = distanceToSegment(origin, wall.a, wall.b);
      return distance <= radius && (wall.kind !== 'window' || distance > windowRange);
    });
  }
  function lightPolygon(origin, radius, walls, windowRange = 0) {
    const nearby = nearbySightWalls(origin, radius, walls, windowRange);
    const angles = Array.from({ length: 72 }, (_, i) => i / 72 * Math.PI * 2 - Math.PI);
    for (const { a, b } of nearby) {
      for (const end of [a, b]) {
        const angle = Math.atan2(end.y - origin.y, end.x - origin.x);
        angles.push(angle - 0.0001, angle, angle + 0.0001);
      }
    }
    return angles.sort((a, b) => a - b).map(angle => {
      const rayX = Math.cos(angle), rayY = Math.sin(angle);
      let length = radius;
      for (const wall of nearby) length = Math.min(length, hit(origin.x, origin.y, rayX, rayY, wall));
      return { x: origin.x + rayX * length, y: origin.y + rayY * length };
    });
  }
  function visibleCells(map, origins, walls) {
    const visible = new Set();
    for (const token of origins) {
      const range = token.range ?? 6;
      if (isHex(map) || map.gridType === 'free') {
        const origin = tokenCenter(map, token), radius = map.grid * range;
        const nearby = nearbySightWalls(origin, radius, walls, map.grid);
        for (const { col, row } of cellsInBox(map, origin.x - radius, origin.y - radius, origin.x + radius, origin.y + radius)) {
          const center = cellCenter(map, col, row);
          const key = col + ',' + row;
          if (distance(origin, center) <= radius + epsilon && !visible.has(key) &&
              (!nearby.length || !blocked(nearby, origin, center))) visible.add(key);
        }
        continue;
      }
      const shift = (Math.max(1, token.size ?? 1) - 1) / 2;
      const x = token.col + shift, y = token.row + shift;
      const origin = tokenCenter(map, token);
      const nearby = nearbySightWalls(origin, map.grid * range, walls, map.grid);
      const rangeSquared = range * range;
      for (let row = Math.max(0, Math.ceil(y - range)); row <= y + range; row++) {
        const rowDistance = (row - y) ** 2;
        for (let col = Math.max(0, Math.ceil(x - range)); col <= x + range; col++) {
          if (rowDistance + (col - x) ** 2 > rangeSquared) continue;
          const cell = `${col},${row}`;
          if (!visible.has(cell) && (!nearby.length || !blocked(nearby, origin, cellCenter(map, col, row)))) visible.add(cell);
        }
      }
    }
    return visible;
  }
  return { orientedSize, project, inverse, transform, cellCenter, cellAt, validCell, routeDistance, routeLegs, routeBlocked,
    blockingWalls, sameWalls, blocked, lightPolygon, distanceToSegment, visibleCells, footprintsOverlap, tokenCenter,
    gridTypes, isHex, gridTile, hexCorners, gridGeometry, cellsInBox, applyGrid, movementCost, zoneSpan, groupMove };
})();
if (typeof module !== 'undefined') module.exports = MapGeometry;
