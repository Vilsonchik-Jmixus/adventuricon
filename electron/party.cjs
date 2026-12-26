const { randomUUID, createHash } = require('node:crypto');
const { effectsFor } = require('./combat-rules.cjs');

const eligible = actor => actor.role === 'player' || actor.role === 'ally';
const key = actor => actor.role + ':' + actor.name.trim().replace(/\s+/g, ' ').toLowerCase();
function roster(state, sourceId, targetId) {
  const source = state.battles.find(entry => entry.id === sourceId);
  const target = state.battles.find(entry => entry.id === targetId);
  if (!source || !target || source === target) throw new Error('Выбери два разных боя');
  const from = source.combatants.filter(eligible), to = target.combatants.filter(eligible);
  // A second GM window may edit either roster during review. Ignore unrelated
  // changes (camera, music, enemies), but never overwrite an unseen edit.
  const version = createHash('sha256').update(JSON.stringify([sourceId, targetId, from, to])).digest('hex');
  return { from, to, target, version };
}

function partyPreview(state, sourceId, targetId) {
  const { from, to, version } = roster(state, sourceId, targetId);
  const describe = actor => ({
    id: actor.id, name: actor.name, image: actor.image, role: actor.role, hp: actor.hp, maxHp: actor.maxHp,
    resource: actor.resource, maxResource: actor.maxResource, effects: effectsFor(actor, state.rules)
  });
  const counts = new Map(), matches = new Map();
  for (const actor of from) counts.set(key(actor), (counts.get(key(actor)) ?? 0) + 1);
  for (const actor of to) {
    const name = key(actor);
    matches.set(name, matches.has(name) ? null : actor.id);
  }
  return {
    sourceId, targetId, version, targets: to.map(describe),
    members: from.map(actor => ({ ...describe(actor),
      match: actor.role === 'player' && counts.get(key(actor)) === 1 ? matches.get(key(actor)) ?? null : null }))
  };
}

function importParty(state, plan, targetId, requiredSource) {
  if (!plan || plan.targetId !== targetId || (requiredSource && plan.sourceId !== requiredSource)) {
    throw new Error('Бой изменился. Открой перенос заново.');
  }
  const { from, to, target, version } = roster(state, plan.sourceId, targetId);
  if (version !== plan.version) throw new Error('Состояние отряда изменилось. Обнови список и сверь героев.');
  if (!Array.isArray(plan.pairs) || !plan.pairs.length || plan.pairs.length > from.length) {
    throw new Error('Выбери участников для переноса');
  }
  const sources = new Map(from.map(actor => [actor.id, actor]));
  const targets = new Map(to.map(actor => [actor.id, actor]));
  const updates = new Map(), additions = [];
  for (const pair of plan.pairs) {
    const actor = sources.get(pair?.from);
    if (!actor) throw new Error('Проверь выбранных участников отряда');
    sources.delete(actor.id);
    const status = {
      hp: actor.hp, maxHp: actor.maxHp, conditions: [...(actor.conditions ?? [])],
      durations: { ...actor.durations }, exhaustion: actor.exhaustion ?? 0,
      ...(actor.maxResource != null && { maxResource: actor.maxResource, resource: actor.resource ?? actor.maxResource })
    };
    if (pair.to === null) {
      additions.push({ ...actor, ...status, id: randomUUID(), initiative: null, initiativeRoll: null });
    } else {
      const current = targets.get(pair.to);
      if (!current || current.role !== actor.role || updates.has(current.id)) throw new Error('Проверь соответствие героев в новом бою');
      updates.set(current.id, { ...current, ...status });
    }
  }
  const next = {
    ...target,
    combatants: target.combatants.map(actor => updates.get(actor.id) ?? actor).concat(additions),
    history: target.history.filter(item => !updates.has(item.id))
  };
  return state.battles.map(entry => entry === target ? next : entry);
}

module.exports = { partyPreview, importParty };
