const RulesProfile = (() => {
  const catalog = typeof module !== 'undefined' ? require('./system-catalog.js') : SystemCatalog;
  const clean = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
  const between = (value, low, high, fallback) => value !== '' && value != null && Number.isFinite(Number(value))
    ? Math.max(low, Math.min(high, Number(value))) : fallback;
  const whole = (value, low, high, fallback) => Math.round(between(value, low, high, fallback));
  const icon = value => Object.hasOwn(catalog.icons, value) ? value : 'book';
  const id = (value, fallback) => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(value) ? value : fallback;
  const tableSelection = value => Array.isArray(value) ? [...new Set(value.slice(0, 128).map(entry => id(entry, '')).filter(Boolean))] : null;
  const url = value => {
    try {
      const address = new URL(clean(value, 4096));
      return address.protocol === 'https:' && !address.username && !address.password ? address.href : null;
    } catch { return null; }
  };
  function links(value, placeholder, count) {
    const site = url(value?.url);
    if (!site) return null;
    const sublinks = Array.isArray(value.links) ? value.links.slice(0, count) : [];
    return { title: clean(value.title, 50) || placeholder, url: site, icon: icon(value.icon),
      links: sublinks.flatMap(link => {
        const address = url(link?.url);
        return address ? [{ title: clean(link.title, 50) || new URL(address).hostname, url: address, icon: icon(link.icon) }] : [];
      }) };
  }
  function fields(value) {
    const used = new Set();
    return (Array.isArray(value) ? value.slice(0, 40) : []).flatMap((entry, index) => {
      const name = clean(entry?.name, 40);
      if (!name) return [];
      const fieldId = id(entry.id, 'field-' + index);
      if (used.has(fieldId) || fieldId === 'constructor' || fieldId === 'prototype') return [];
      used.add(fieldId);
      const type = ['text', 'number', 'clock', 'check'].includes(entry.type) ? entry.type : 'number';
      const min = type === 'clock' ? 0 : whole(entry.min, -999, 999, 0);
      const max = whole(entry.max, min + 1, type === 'clock' ? 99 : 999999, Math.max(min + 1, 100));
      const field = { id: fieldId, name, type, min, max, icon: icon(entry.icon), public: entry.public === true, reset: entry.reset === true };
      field.value = fieldValue(field, entry.value);
      return [field];
    });
  }
  function fieldValue(field, value) {
    if (field.type === 'text') return clean(value ?? field.value, 600);
    if (field.type === 'check') return (value ?? field.value) === true;
    return whole(value, field.min, field.max, field.value ?? Math.max(field.min, 0));
  }
  function build(value, custom) {
    const conditions = Array.isArray(value.conditions) ? value.conditions.slice(0, 40) : [];
    const presetId = id(value.id, 'custom');
    return {
      id: presetId, baseId: id(value.baseId, presetId), custom,
      name: clean(value.name, 70) || 'Своя система', label: clean(value.label, 70),
      unit: clean(value.unit, 12) || 'кл.', cell: between(value.cell, .01, 1000, 1),
      health: clean(value.health, 20) || 'ХП', resource: clean(value.resource, 20),
      speed: between(value.speed, 0, 99999, custom ? 6 : 30),
      dnd: value.dnd === true, icon: icon(value.icon),
      engine: Object.hasOwn(catalog.engines, value.engine) ? value.engine : 'd20',
      initiative: Object.hasOwn(catalog.initiatives, value.initiative) ? value.initiative : 'd20',
      initiativeField: id(value.initiativeField, ''),
      fieldList: fields(value.fieldList), source: url(value.source),
      reference: links(value.reference ?? (!custom && !value.dnd && value.source ? { title: value.name, url: value.source, icon: value.icon } : null), 'Справочник', 12),
      sheets: links(value.sheets, 'Листы', 12),
      tableIds: tableSelection(value.tableIds),
      conditions: [...new Set(conditions.map(entry => clean(typeof entry === 'string' ? entry : entry?.name, 40)).filter(Boolean))]
        .map(name => ({ id: 'custom:' + name, name, badge: name }))
    };
  }
  const presets = catalog.entries.map(value => Object.freeze(build(value, false)));
  const byId = new Map(presets.map(value => [value.id, value]));
  const defaults = presets[0];
  const normalize = value => {
    if (value?.custom === true) return build(value, true);
    const preset = byId.get(value?.id) ?? defaults;
    const tableIds = tableSelection(value?.tableIds);
    return tableIds ? { ...preset, tableIds } : preset;
  };
  function sheetValues(profile, values = {}, previous = {}) {
    return Object.fromEntries(profile.fieldList.map(field => [field.id, fieldValue(field, Object.hasOwn(values, field.id) ? values[field.id] : previous[field.id])]));
  }
  const actorSheet = (actor, profile) => sheetValues(profile, actor?.sheets?.[profile.id]);
  function nextTurn(actor, profile) {
    if (!profile.fieldList.some(field => field.reset)) return actor;
    const sheet = actorSheet(actor, profile);
    for (const field of profile.fieldList) if (field.reset) sheet[field.id] = field.value;
    return { ...actor, sheets: { ...actor.sheets, [profile.id]: sheet } };
  }
  const amount = (base, profile = defaults) => Number((base * profile.cell / 5).toFixed(4));
  const distance = (base, profile = defaults) => amount(base, profile) + ' ' + profile.unit;
  const fromDisplay = (value, profile = defaults) => Number(value) / profile.cell * 5;
  const rollDie = (sides) => Math.floor(Math.random() * sides) + 1;
  function check(profile, input = {}, d = rollDie) {
    const { engine } = profile;
    const pool = whole(input.pool, 1, 50, 5);
    const modifier = whole(input.modifier, -100, 100, 0);
    const dc = whole(input.difficulty, -10, 999, 10);
    if (engine === 'percentile') {
      const skill = whole(input.difficulty, 1, 99, 50);
      const modifierDice = whole(input.percentileDice, -2, 2, 0);
      const ones = d(10) - 1;
      const candidates = Array.from({ length: Math.abs(modifierDice) + 1 }, () => (d(10) - 1) * 10 + ones || 100);
      const total = modifierDice < 0 ? Math.max(...candidates) : Math.min(...candidates);
      const degree = total === 1 ? 'Критический успех' : total >= (skill < 50 ? 96 : 100) ? 'Провал с осложнением'
        : total <= Math.floor(skill / 5) ? 'Экстремальный успех' : total <= Math.floor(skill / 2) ? 'Трудный успех' : total <= skill ? 'Успех' : 'Провал';
      return { faces: candidates.map(value => ({ value })), total, degree };
    }
    if (['hunger', 'pool-d10', 'wrath'].includes(engine)) {
      const threshold = engine === 'pool-d10' ? whole(input.threshold, 2, 10, 8) : 6;
      const special = engine === 'hunger' ? whole(input.hunger, 0, Math.min(5, pool), 0) : Number(engine === 'wrath');
      const faces = Array.from({ length: pool }, (_, i) => ({ value: d(engine === 'wrath' ? 6 : 10), special: i < special }));
      let total;
      const difficulty = whole(input.difficulty, 1, 50, 3);
      if (engine === 'wrath') {
        total = faces.reduce((sum, { value }) => sum + (value === 6 ? 2 : Number(value >= 4)), 0);
        const degree = total >= difficulty ? 'Успех' : 'Провал';
        return { faces, total, degree: faces[0].value === 1 ? degree + ' · осложнение Ярости'
          : faces[0].value === 6 && total >= difficulty ? degree + ' · 6 на кубике Ярости' : degree };
      }
      total = faces.filter(die => die.value >= threshold).length;
      if (engine === 'hunger') {
        const pairs = Math.floor(faces.filter(die => die.value === 10).length / 2);
        total += 2 * pairs;
        const degree = total >= difficulty
          ? pairs ? faces.some(die => die.special && die.value === 10) ? 'Кровавый критический успех' : 'Критический успех' : 'Успех'
          : faces.some(die => die.special && die.value === 1) ? 'Звериный провал' : 'Провал';
        return { faces, total, degree };
      }
      if (input.cancelOnes === true) total = Math.max(0, total - faces.filter(die => die.value === 1).length);
      return { faces, total, degree: total >= difficulty ? 'Успех' : 'Провал' };
    }
    if (engine === 'fate') {
      const faces = Array.from({ length: 4 }, () => ({ value: d(3) - 2 }));
      const total = faces.reduce((sum, die) => sum + die.value, modifier);
      return { faces, total, degree: total < dc ? 'Неудача' : total === dc ? 'Ничья' : total - dc >= 3 ? 'Успех со стилем' : 'Успех' };
    }
    const candidates = Array.from({ length: !input.edge || engine === 'degrees' ? 1 : 2 }, () => d(20));
    const natural = input.edge === 'low' ? Math.min(...candidates) : Math.max(...candidates);
    const total = natural + modifier;
    let degree = total >= dc ? 'Успех' : 'Провал';
    if (engine === 'degrees') {
      const index = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
      const adjusted = Math.max(0, Math.min(3, index + (natural === 20 ? 1 : natural === 1 ? -1 : 0)));
      degree = ['Критический провал', 'Провал', 'Успех', 'Критический успех'][adjusted];
    }
    return { faces: candidates.map(value => ({ value })), total, degree };
  }
  return { defaults, presets, normalize, icon, fields, actorSheet, sheetValues, nextTurn, amount, distance, fromDisplay, check,
    engines: catalog.engines, initiatives: catalog.initiatives, icons: catalog.icons, tableSelection };
})();
if (typeof module !== 'undefined') module.exports = RulesProfile;
