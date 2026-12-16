const { randomUUID } = require('node:crypto');
const { initialState } = require('./model.cjs');

function prepareBundle(state, kind, requested) {
  const selected = new Set(Array.isArray(requested) ? requested : []);
  const scenes = kind === 'scene' ? state.scenes.filter(item => selected.has(item.id)) : [];
  const boardIds = new Set(kind === 'map' ? selected : []);
  const battleIds = new Set(), actorIds = new Set(), galleryIds = new Set(), noteIds = new Set(), trackIds = new Set();
  const libraryIds = new Set(kind === 'npc' ? selected : []);
  for (const scene of scenes) {
    boardIds.add(scene.mapId);
    battleIds.add(scene.battleId);
    noteIds.add(scene.noteId);
    trackIds.add(scene.trackId);
    for (const entry of scene.showQueue ?? []) {
      if (entry.source === 'gallery') galleryIds.add(entry.id);
      if (entry.source === 'portrait') actorIds.add(entry.id);
    }
  }
  if (!scenes.length && !state.boards.some(item => boardIds.has(item.id)) && !state.library.some(item => libraryIds.has(item.id))) {
    throw new Error('Выбери материалы для набора');
  }
  const boardsById = new Map(state.boards.map(item => [item.id, item]));
  const battlesById = new Map(state.battles.map(item => [item.id, item]));
  const actorBattle = new Map(state.battles.flatMap(battle => battle.combatants.map(actor => [actor.id, battle.id])));
  const floors = new Map();
  for (const item of state.boards) {
    if (!item.floorGroup) continue;
    if (!floors.has(item.floorGroup)) floors.set(item.floorGroup, []);
    floors.get(item.floorGroup).push(item.id);
  }
  for (const id of actorIds) battleIds.add(actorBattle.get(id));
  const boards = [], battles = [];
  let boardCount = -1, battleCount = -1;
  const visitedBoards = new Set(), visitedBattles = new Set();
  while (boardCount !== boardIds.size || battleCount !== battleIds.size) {
    boardCount = boardIds.size;
    battleCount = battleIds.size;
    for (const id of boardIds) {
      if (!id || visitedBoards.has(id)) continue;
      visitedBoards.add(id);
      const board = boardsById.get(id);
      if (!board) continue;
      boards.push(board);
      for (const peer of floors.get(board.floorGroup) ?? []) boardIds.add(peer);
      for (const entry of board.terrain) if (entry.kind === 'portal') boardIds.add(entry.targetMapId);
      for (const token of board.tokens) battleIds.add(actorBattle.get(token.combatantId));
      for (const pin of board.notePins) noteIds.add(pin.noteId);
    }
    for (const id of battleIds) {
      if (!id || visitedBattles.has(id)) continue;
      visitedBattles.add(id);
      const battle = battlesById.get(id);
      if (!battle) continue;
      battles.push(battle);
      boardIds.add(battle.linkedMapId);
      for (const entry of battle.events ?? []) {
        boardIds.add(entry.actions?.mapId);
        trackIds.add(entry.actions?.trackId);
        libraryIds.add(entry.actions?.templateId);
      }
    }
  }
  const tracks = state.music.tracks.filter(item => trackIds.has(item.id));
  const library = state.library.filter(item => libraryIds.has(item.id));
  const gallery = state.gallery.filter(item => galleryIds.has(item.id));
  const notes = state.story.notes.filter(item => noteIds.has(item.id));
  const links = state.story.links.filter(item => noteIds.has(item.from) && noteIds.has(item.to));
  return { boards, battles, scenes, tracks, library, gallery, notes, links };
}
function bundleMedia(bundle) {
  return new Set([
    ...bundle.boards.flatMap(item => [item.map.image, ...item.terrain.map(entry => entry.kind === 'sound' ? entry.asset : entry.image)]),
    ...bundle.battles.flatMap(item => item.combatants.map(actor => actor.image)),
    ...bundle.gallery.map(item => item.image),
    ...bundle.library.map(item => item.image),
    ...bundle.notes.flatMap(item => item.images ?? []),
    ...bundle.tracks.map(item => item.asset)
  ].filter(Boolean));
}
function mergeBundle(state, bundle, assets) {
  const idsFor = values => new Map(values.map(value => [value.id, randomUUID()]));
  const mapIds = idsFor(bundle.boards), battleIds = idsFor(bundle.battles), sceneIds = idsFor(bundle.scenes);
  const noteIds = idsFor(bundle.notes), trackIds = idsFor(bundle.tracks), galleryIds = idsFor(bundle.gallery);
  const actorIds = idsFor(bundle.battles.flatMap(battle => battle.combatants));
  const libraryIds = idsFor(bundle.library), floorIds = new Map();
  const terrainIds = new Map(bundle.boards.map(board => [board.id, idsFor(board.terrain)]));
  const media = value => assets.get(value) ?? null;
  const boards = bundle.boards.map(board => {
    if (board.floorGroup && !floorIds.has(board.floorGroup)) floorIds.set(board.floorGroup, randomUUID());
    const terrain = terrainIds.get(board.id);
    return {
      ...board, id: mapIds.get(board.id), floorGroup: floorIds.get(board.floorGroup) ?? null,
      map: { ...board.map, image: media(board.map.image) },
      tokens: (board.tokens ?? []).filter(token => actorIds.has(token.combatantId)).map(token => ({ ...token, combatantId: actorIds.get(token.combatantId) })),
      terrain: board.terrain.filter(item => item.kind !== 'portal' || mapIds.has(item.targetMapId)).map(item => ({ ...item, id: terrain.get(item.id),
        ...(item.kind === 'sound' ? { asset: media(item.asset) }
          : item.kind === 'item' ? { image: media(item.image) } : item.kind === 'portal' ? { targetMapId: mapIds.get(item.targetMapId) } : {}) })),
      zones: (board.zones ?? []).map(zone => ({ ...zone, id: randomUUID(), fired: false, doorId: terrain.get(zone.doorId) ?? null })),
      drawings: (board.drawings ?? []).map(item => ({ ...item, id: randomUUID() })),
      templates: (board.templates ?? []).map(item => ({ ...item, id: randomUUID() })),
      notePins: (board.notePins ?? []).filter(pin => noteIds.has(pin.noteId))
        .map(pin => ({ ...pin, id: randomUUID(), noteId: noteIds.get(pin.noteId) })),
      fog: { enabled: !!board.fog?.enabled, explored: [] },
    };
  });
  const battles = bundle.battles.map(battle => ({
    ...battle, id: battleIds.get(battle.id), linkedMapId: mapIds.get(battle.linkedMapId) ?? null,
    round: 1, turn: null, acted: [], history: [], manualOrder: null, movementUsed: 0,
    combatants: battle.combatants.map(actor => ({ ...actor, id: actorIds.get(actor.id), image: media(actor.image), initiativeRoll: null })),
    events: (battle.events ?? []).map(event => {
      const a = event.actions;
      return { ...event, id: randomUUID(), fired: false, actions: a ? { ...a, mapId: mapIds.get(a.mapId) ?? null,
        doorId: terrainIds.get(a.mapId)?.get(a.doorId) ?? null, templateId: libraryIds.get(a.templateId) ?? null,
        trackId: trackIds.get(a.trackId) ?? null } : null };
    })
  }));
  const scenes = bundle.scenes.map(scene => ({
    ...scene, id: sceneIds.get(scene.id), mapId: mapIds.get(scene.mapId) ?? null,
    battleId: battleIds.get(scene.battleId) ?? null, trackId: trackIds.get(scene.trackId) ?? null,
    noteId: noteIds.get(scene.noteId) ?? null,
    showQueue: (scene.showQueue ?? []).flatMap(item => {
      if (item.source === 'location' || item.source === 'map') return [item];
      const id = (item.source === 'gallery' ? galleryIds : actorIds).get(item.id);
      return id ? [{ ...item, id }] : [];
    })
  }));
  const tracks = bundle.tracks.map(item => ({ ...item, id: trackIds.get(item.id), asset: media(item.asset) })).filter(item => item.asset);
  const notes = bundle.notes.map(note => ({ ...note, id: noteIds.get(note.id), images: (note.images ?? []).map(media).filter(Boolean) }));
  const noteOffset = Math.min(900000, state.story.notes.reduce((y, item) => Math.max(y, item.y), -300) + 360 -
    notes.reduce((y, item) => Math.min(y, item.y), 0));
  return {
    ...state, revision: state.revision + 1,
    boards: [...state.boards, ...boards], battles: [...state.battles, ...battles], scenes: [...state.scenes, ...scenes],
    gallery: [...state.gallery, ...bundle.gallery.map(item => ({ ...item, id: galleryIds.get(item.id), image: media(item.image) })).filter(item => item.image)],
    library: [...state.library, ...bundle.library.map(item => ({ ...item, id: libraryIds.get(item.id), image: media(item.image) }))],
    story: { ...state.story, notes: [...state.story.notes, ...notes.map(note => ({ ...note, y: Math.min(1000000, note.y + noteOffset) }))],
      links: [...state.story.links, ...bundle.links.filter(link => noteIds.has(link.from) && noteIds.has(link.to))
        .map(link => ({ id: randomUUID(), from: noteIds.get(link.from), to: noteIds.get(link.to) }))] },
    music: { ...state.music, tracks: [...state.music.tracks, ...tracks], folders: [...new Set([...state.music.folders, ...tracks.map(item => item.folder)])] },
  };
}
// Reuse the campaign schema and migration for on-disk records. Placeholder IDs are excluded by the manifest.
function bundleState(bundle) {
  const blank = initialState();
  return {
    ...blank, boards: bundle.boards.length ? bundle.boards : blank.boards, battles: bundle.battles.length ? bundle.battles : blank.battles,
    activeMapId: bundle.boards[0]?.id ?? blank.activeMapId, activeBattleId: bundle.battles[0]?.id ?? blank.activeBattleId,
    gallery: bundle.gallery, library: bundle.library, scenes: bundle.scenes, music: { ...blank.music, tracks: bundle.tracks },
    story: { notes: bundle.notes, links: bundle.links, strokes: [] },
  };
}
module.exports = { prepareBundle, bundleMedia, mergeBundle, bundleState };
