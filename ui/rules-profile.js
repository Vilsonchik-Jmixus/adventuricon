const RulesProfile = (() => {
  const defaults = Object.freeze({ name: 'D&D 5e', unit: 'фут.', cell: 5, health: 'ХП', resource: '', conditions: [], custom: false });
  const clean = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
  function normalize(value) {
    if (!value?.custom) return defaults;
    const cell = Number(value.cell);
    const conditions = Array.isArray(value.conditions) ? value.conditions.slice(0, 30) : [];
    return {
      custom: true, name: clean(value.name, 50) || 'Своя система',
      unit: clean(value.unit, 12) || 'кл.', cell: Number.isFinite(cell) ? Math.min(1000, Math.max(.01, cell)) : 1,
      health: clean(value.health, 20) || 'ХП', resource: clean(value.resource, 20),
      conditions: [...new Set(conditions.map(entry => clean(typeof entry === 'string' ? entry : entry?.name, 40)).filter(Boolean))]
        .map(name => ({ id: 'custom:' + name, name, badge: name }))
    };
  }
  const amount = (base, profile = defaults) => Number((base * profile.cell / 5).toFixed(4));
  const distance = (base, profile = defaults) => amount(base, profile) + ' ' + profile.unit;
  const fromDisplay = (value, profile = defaults) => Number(value) / profile.cell * 5;
  return { defaults, normalize, amount, distance, fromDisplay };
})();
if (typeof module !== 'undefined') module.exports = RulesProfile;
