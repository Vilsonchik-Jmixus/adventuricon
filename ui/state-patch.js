// Both ends of the ordered Electron state channel use this codec. A full
// snapshot on init or campaign change is always self-contained. Apply only
// to the already-filtered window view, never to the GM model itself.
const StatePatch = (() => {
  const sections = ['story', 'music'];
  function encodeArray(next, before) {
    if (!Array.isArray(before) || before.length < 4) return next;
    let offset = 0, tail = 0;
    const min = Math.min(before.length, next.length);
    while (offset < min && before[offset] === next[offset]) offset++;
    while (tail < min - offset && before[before.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
    if (offset + tail < 2) return next;
    return { offset, remove: before.length - offset - tail, items: next.slice(offset, next.length - tail) };
  }
  function encode(fields, previous, nested = false) {
    const patch = {};
    for (const [name, value] of Object.entries(fields)) {
      const old = previous[name];
      if (value === old) continue;
      if (Array.isArray(value)) patch[name] = encodeArray(value, old);
      else if (!nested && old && value && sections.includes(name)) patch[name] = encode(value, old, true);
      else patch[name] = value;
    }
    return patch;
  }
  function decode(patch, previous, nested = false) {
    const next = { ...previous };
    for (const [name, value] of Object.entries(patch)) {
      const old = previous[name];
      if (Array.isArray(old) && !Array.isArray(value) && value && Array.isArray(value.items)) {
        const { offset, remove, items } = value;
        next[name] = old.slice(0, offset).concat(items, old.slice(offset + remove));
      } else if (!nested && old && value && sections.includes(name)) next[name] = decode(value, old, true);
      else next[name] = value;
    }
    return next;
  }
  return { encode, decode };
})();
if (typeof module !== 'undefined') module.exports = StatePatch;
