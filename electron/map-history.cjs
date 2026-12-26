const fields = {
  'token:add': 'tokens', 'token:move': 'tokens', 'token:move-group': 'tokens', 'token:remove': 'tokens', 'token:visibility': 'tokens',
  'token:settings': 'tokens', 'library:deploy': 'tokens',
  'template:add': 'templates', 'template:edit': 'templates', 'template:remove': 'templates',
  'terrain:add': 'terrain', 'terrain:edit-item': 'terrain', 'terrain:edit-light': 'terrain', 'terrain:edit-portal': 'terrain',
  'terrain:door': 'terrain', 'terrain:remove': 'terrain', 'terrain:edit-sound': 'terrain',
  'map:pin': 'notePins', 'map:unpin': 'notePins', 'fog:enabled': 'fog', 'fog:reset': 'fog',
  'zone:save': 'zones', 'zone:remove': 'zones',
};
const mapKeys = ['image', 'grid', 'offsetX', 'offsetY', 'opacity', 'color', 'visible', 'playerGrid', 'tokenNames', 'tokenNameSize',
  'playerNameMin', 'playerOutline', 'playerOutlineColor', 'playerHealth', 'playerFit', 'playerRotation', 'rotation', 'diagonals', 'gridType', 'gridEven'];
const sameCell = (a, b) => a === b || a?.col === b?.col && a?.row === b?.row;
const sameNameColor = (a, b) => a === b || a && b && typeof a === 'object' && typeof b === 'object' &&
  a.from === b.from && a.to === b.to;
const sameToken = (a, b) => sameCell(a, b) && Boolean(a?.hidden) === Boolean(b?.hidden) &&
  (a?.elevation ?? 0) === (b?.elevation ?? 0) && a?.visionFeet === b?.visionFeet && a?.tokenFrame === b?.tokenFrame &&
  a?.nameDisplay === b?.nameDisplay && a?.nameSize === b?.nameSize && a?.nameText === b?.nameText &&
  sameNameColor(a?.nameColor, b?.nameColor);
const tokensById = tokens => new Map(tokens.map(token => [token.combatantId, token]));

function tokenChanges(before, after) {
  if (before === after) return [];
  const oldTokens = tokensById(before), newTokens = tokensById(after);
  return [...new Set([...oldTokens.keys(), ...newTokens.keys()])].flatMap((id, index) => {
    const previous = oldTokens.get(id), current = newTokens.get(id);
    return sameToken(previous, current) ? [] : [{ id, previous, current, index }];
  });
}

function rememberTravel(source, target, nextSource, nextTarget) {
  return { field: 'travel', from: source.id, to: target.id,
    sourceChanges: tokenChanges(source.tokens, nextSource.tokens), targetChanges: tokenChanges(target.tokens, nextTarget.tokens) };
}

function rememberMapAction(action, before, after) {
  if (action.type === 'map:image' || action.type === 'map:settings') {
    const changed = mapKeys.filter(key => before.map[key] !== after.map[key]);
    if (!changed.length) return null;
    return { field: 'map', previous: Object.fromEntries(changed.map(key => [key, before.map[key]])),
      fog: changed.some(key => ['image', 'grid', 'offsetX', 'offsetY', 'gridType', 'gridEven'].includes(key)) ? before.fog : undefined,
      gridTokens: before.tokens === after.tokens ? undefined : before.tokens };
  }
  if (action.type === 'map:draw' && after.drawings.length > before.drawings.length) {
    return { field: 'drawings', added: after.drawings.at(-1).id };
  }
  if (action.type === 'map:erase') {
    const index = before.drawings.findIndex(stroke => stroke.id === action.payload.id);
    return index < 0 ? null : { field: 'drawings', index, removed: before.drawings[index] };
  }
  const field = fields[action.type];
  if (action.type === 'token:move' || action.type === 'token:move-group') {
    const changes = tokenChanges(before.tokens, after.tokens);
    if (!changes.length && before.zones === after.zones && before.terrain === after.terrain) return null;
    return { field, changes,
      ...(before.zones !== after.zones ? { zones: before.zones } : {}),
      ...(before.terrain !== after.terrain ? { terrain: before.terrain, fog: before.fog } : {}) };
  }
  if (field === 'tokens') {
    const changes = tokenChanges(before.tokens, after.tokens);
    return changes.length ? { field, changes } : null;
  }
  if (!field || JSON.stringify(before[field]) === JSON.stringify(after[field])) return null;
  return { field, previous: before[field] };
}

function restoreTokens(tokens, changes, existing, strict = false) {
  const current = tokensById(tokens);
  const eligible = changes.filter(change => {
    if (!existing.has(change.id)) return false;
    if (sameToken(current.get(change.id), change.current)) return true;
    if (strict) throw new Error('Жетоны уже переместились. Сначала отмени последующие перемещения.');
    return false;
  });
  const moving = new Set(eligible.map(change => change.id));
  const stationary = tokens.filter(token => !moving.has(token.combatantId));
  const restored = eligible.flatMap(change => change.previous ? [change.previous] : []);
  if (strict && restored.some(token => stationary.some(other => sameCell(token, other)))) {
    throw new Error('Клетка для возврата занята. Освободи её и повтори отмену.');
  }
  // Preserve the original paint order, including after a group moved or
  // travelled to another board. Changes are in the old token array's order.
  const result = [];
  let i = 0;
  for (const change of eligible) {
    if (!change.previous) continue;
    while (i < stationary.length && result.length < change.index) result.push(stationary[i++]);
    result.push(change.previous);
  }
  return result.concat(stationary.slice(i));
}

function undoMapAction(state, entry) {
  if (entry.field === 'travel') {
    const source = state.boards.find(map => map.id === entry.from);
    const target = state.boards.find(map => map.id === entry.to);
    if (!source || !target) throw new Error('Одна из карт перехода удалена');
    const existing = new Set(state.battles.flatMap(battle => battle.combatants.map(actor => actor.id)));
    const restore = (board, changes) => changes.length ? { ...board, tokens: restoreTokens(board.tokens, changes, existing, true) } : board;
    return { ...state, revision: state.revision + 1, activeMapId: source.id,
      boards: state.boards.map(map => map === source ? restore(map, entry.sourceChanges) :
        map === target ? restore(map, entry.targetChanges) : map) };
  }
  const board = state.boards.find(item => item.id === state.activeMapId);
  let previous = entry.previous;
  if (entry.added) previous = board.drawings.filter(stroke => stroke.id !== entry.added);
  if (entry.removed) previous = board.drawings.toSpliced(entry.index, 0, entry.removed);
  if (entry.field === 'tokens') {
    previous = board.tokens;
    if (entry.changes.length) {
      const ids = new Set(state.battles.flatMap(battle => battle.combatants.map(actor => actor.id)));
      previous = restoreTokens(board.tokens, entry.changes, ids);
    }
  }
  if (entry.field === 'notePins') previous = previous.filter(pin => state.story.notes.some(note => note.id === pin.noteId));
  const validPortals = terrain => terrain.filter(item => item.kind !== 'portal' || state.boards.some(map => map.id === item.targetMapId));
  if (entry.field === 'terrain') previous = validPortals(previous);
  if (entry.field === 'map') previous = { ...board.map, ...previous };
  // A combatant may have been removed from the tracker after changing grid
  // type. Only restore positions for tokens that still exist on this board.
  const grid = entry.gridTokens && tokensById(entry.gridTokens);
  const movement = entry.movement;
  const battles = movement ? state.battles.map(battle =>
    battle.id === movement.battleId && battle.round === movement.round && battle.turn === movement.actorId
      ? { ...battle, movementUsed: Math.max(0, (battle.movementUsed ?? 0) - movement.spent) } : battle
  ) : state.battles;
  return { ...state, revision: state.revision + 1,
    battles,
    boards: state.boards.map(item => item === board ? { ...item, [entry.field]: previous,
      ...(grid ? { tokens: item.tokens.map(token => {
        const position = grid.get(token.combatantId);
        return position ? { ...token, col: position.col, row: position.row } : token;
      }) } : {}),
      terrain: entry.terrain ? validPortals(entry.terrain) : (entry.field === 'terrain' ? previous : item.terrain),
      zones: entry.zones ?? (entry.field === 'zones' ? previous : item.zones),
      fog: entry.fog ?? (entry.field === 'fog' ? previous : item.fog) } : item) };
}

// Derive the inverse from the change that actually succeeded. Replaying a
// reducer command could roll new IDs, reset effects or fire a zone twice.
function inverseMapAction(before, after, entry) {
  const board = before.boards.find(item => item.id === before.activeMapId);
  const next = after.boards.find(item => item.id === board.id);
  if (entry.field === 'travel') {
    const other = before.boards.find(item => item.id === entry.from);
    const changed = after.boards.find(item => item.id === entry.from);
    return rememberTravel(board, other, next, changed);
  }
  if (entry.field === 'tokens') {
    const inverse = { field: 'tokens', changes: tokenChanges(board.tokens, next.tokens) };
    if (entry.zones) inverse.zones = board.zones;
    if (entry.terrain) inverse.terrain = board.terrain;
    if (entry.fog) inverse.fog = board.fog;
    if (entry.movement) {
      const current = before.battles.find(item => item.id === entry.movement.battleId);
      const restored = after.battles.find(item => item.id === entry.movement.battleId);
      const diff = (restored?.movementUsed ?? 0) - (current?.movementUsed ?? 0);
      if (diff) inverse.movement = { ...entry.movement, spent: diff };
    }
    return inverse.changes.length || inverse.zones || inverse.terrain || inverse.movement ? inverse : null;
  }
  if (entry.field === 'map') return rememberMapAction({ type: 'map:settings' }, board, next);
  if (entry.added) return rememberMapAction({ type: 'map:erase', payload: { id: entry.added } }, board, next);
  if (entry.removed) return { field: 'drawings', added: entry.removed.id };
  return { field: entry.field, previous: board[entry.field] };
}

module.exports = { rememberMapAction, rememberTravel, undoMapAction, inverseMapAction };
