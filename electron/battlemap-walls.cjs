const { randomUUID } = require('node:crypto');
const masks = require('./battlemap-walls.json');

// Merge consecutive exposed tile edges. Openings drawn by the generator remain
// open. The resulting segments behave like walls drawn by the GM, including undo.
function battlemapWalls(id, grid) {
  if (!Object.hasOwn(masks, id)) return [];
  const cells = masks[id], height = cells.length, width = cells[0].length;
  const solid = (x, y) => cells[y]?.[x] === '#';
  const walls = [];
  for (const vertical of [false, true]) {
    const [lines, length] = vertical ? [width, height] : [height, width];
    for (let line = 0; line <= lines; line++) {
      const point = pos => vertical ? { x: line * grid, y: pos * grid } : { x: pos * grid, y: line * grid };
      let start = -1;
      for (let pos = 0; pos <= length; pos++) {
        const border = pos < length && (vertical ? solid(line - 1, pos) !== solid(line, pos)
          : solid(pos, line - 1) !== solid(pos, line));
        if (border && start < 0) start = pos;
        if (!border && start >= 0) {
          walls.push({ id: randomUUID(), kind: 'wall', a: point(start), b: point(pos), open: false });
          start = -1;
        }
      }
    }
  }
  return walls;
}
module.exports = { battlemapWalls };
