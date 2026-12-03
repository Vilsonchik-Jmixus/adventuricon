function createSystemEditor({ getState, dispatch, context, openDialog, closeDialog, toast }) {
  const get = id => document.getElementById(id);
  const dialog = get('rules-settings-dialog'), form = get('rules-settings-form'), fields = form.elements;
  const custom = get('custom-rules-fields'), attributes = get('profile-fields'), sites = get('profile-websites');
  const tables = get('profile-table-checklist'), file = get('rules-profile-file');
  const fillOptions = (select, values) => select.replaceChildren(...Object.entries(values).map(([id, name]) => new Option(name, id)));
  fillOptions(fields.icon, RulesProfile.icons);
  fillOptions(fields.engine, RulesProfile.engines);
  fillOptions(fields.initiative, RulesProfile.initiatives);
  let editingContext, source, afterSetup, tablesChanged = false, usingDefaults = false;

  function availableProfiles(selected) {
    const { systemProfiles, rulesSaved } = getState();
    const saved = new Map((systemProfiles ?? []).map(profile => [profile.id, profile]));
    if (rulesSaved && !saved.has(rulesSaved.id)) saved.set(rulesSaved.id, rulesSaved);
    if (selected?.custom) saved.set(selected.id, selected);
    return [...saved.values()];
  }
  const optionValue = profile => profile.custom ? 'saved:' + profile.id : profile.id === 'dnd-2014' ? 'dnd' : profile.id;
  function populateProfiles(profile) {
    const saved = availableProfiles(profile);
    fields.custom.replaceChildren(
      ...RulesProfile.presets.map(entry => new Option(entry.label || entry.name, optionValue(entry))),
      new Option('Создать свою систему', 'custom'),
      ...saved.map(entry => new Option(entry.name, optionValue(entry)))
    );
    fields.custom.value = optionValue(profile);
  }
  function readAttributeRows() {
    return [...attributes.children].map(row => {
      const read = name => row.querySelector('[data-field="' + name + '"]');
      const type = read('type').value;
      const raw = read('value').value;
      return { id: row.dataset.id, name: read('name').value, icon: read('icon').value, type,
        min: read('min').value, max: read('max').value,
        value: type === 'check' ? raw === '1' || raw.toLowerCase() === 'да' : raw,
        public: read('public').checked, reset: read('reset').checked };
    });
  }
  function refreshInitiative(selected = fields.initiativeField.value) {
    const stats = readAttributeRows().filter(field => field.name && ['clock', 'number'].includes(field.type));
    fields.initiativeField.replaceChildren(new Option('Выбери поле', ''), ...stats.map(field => new Option(field.name, field.id)));
    fields.initiativeField.value = stats.some(field => field.id === selected) ? selected : '';
    get('initiative-field-option').hidden = fields.initiative.value !== 'stat';
  }
  function addAttribute(field = {}) {
    if (attributes.children.length >= 40) return;
    const row = document.createElement('div');
    row.className = 'profile-field-row form-grid';
    row.dataset.id = field.id || 'f-' + crypto.randomUUID();
    row.innerHTML = `<label>Поле<input data-field="name" maxlength="40"></label>
      <label>Тип<select data-field="type"><option value="number">Число</option><option value="clock">Шкала</option>
      <option value="text">Текст</option><option value="check">Флажок</option></select></label>
      <label>Значок<select data-field="icon"></select></label>
      <label>Начальное значение<input data-field="value" maxlength="600"></label>
      <label data-profile-bound>Минимум<input data-field="min" type="number" step="1"></label>
      <label data-profile-bound>Максимум<input data-field="max" type="number" step="1"></label>
      <label class="checkbox-label"><input type="checkbox" data-field="public"> Видно игрокам</label>
      <label class="checkbox-label"><input type="checkbox" data-field="reset"> Сброс в начале хода</label>
      <button type="button" data-pixel-icon="trash" aria-label="Удалить поле"></button>`;
    const at = name => row.querySelector('[data-field="' + name + '"]');
    fillOptions(at('icon'), RulesProfile.icons);
    for (const [key, value] of Object.entries({ name: field.name ?? '', type: field.type ?? 'number',
      icon: field.icon ?? 'book', value: typeof field.value === 'boolean' ? Number(field.value) : field.value ?? 0,
      min: field.min ?? 0, max: field.max ?? 100 })) at(key).value = value;
    at('public').checked = field.public === true;
    at('reset').checked = field.reset === true;
    const refresh = () => {
      row.querySelectorAll('[data-profile-bound]').forEach(label => { label.hidden = ['text', 'check'].includes(at('type').value); });
      refreshInitiative();
    };
    row.onchange = refresh;
    row.querySelector('button').onclick = () => { row.remove(); refreshInitiative(); };
    attributes.append(row);
    refresh();
    return at('name');
  }
  function addShortcut(list, entry = {}) {
    if (list.children.length >= 12) return;
    const row = document.createElement('div');
    row.className = 'profile-shortcut';
    row.innerHTML = `<label>Подраздел<input data-site-title maxlength="50"></label>
      <label>HTTPS<input data-site-url type="url" maxlength="4096"></label>
      <label>Значок<select data-site-icon></select></label>
      <button type="button" data-pixel-icon="trash" aria-label="Удалить подраздел"></button>`;
    fillOptions(row.querySelector('[data-site-icon]'), RulesProfile.icons);
    row.querySelector('[data-site-title]').value = entry.title ?? '';
    row.querySelector('[data-site-url]').value = entry.url ?? '';
    row.querySelector('[data-site-icon]').value = entry.icon ?? 'book';
    row.querySelector('button').onclick = () => row.remove();
    list.append(row);
    return row.querySelector('[data-site-title]');
  }
  function website(role, title, site) {
    const section = document.createElement('fieldset');
    section.className = 'profile-website';
    section.dataset.role = role;
    section.innerHTML = `<legend>${title}</legend><div class="form-grid">
      <label>Название вкладки<input data-site-title maxlength="50"></label>
      <label>HTTPS-адрес<input data-site-url type="url" maxlength="4096" placeholder="https://"></label>
      <label>Значок<select data-site-icon></select></label></div>
      <div class="profile-shortcuts"></div><button type="button" data-pixel-icon="plus">Подраздел</button>`;
    fillOptions(section.querySelector('[data-site-icon]'), RulesProfile.icons);
    section.querySelector('[data-site-title]').value = site?.title ?? '';
    section.querySelector('[data-site-url]').value = site?.url ?? '';
    section.querySelector('[data-site-icon]').value = site?.icon ?? 'book';
    const list = section.querySelector('.profile-shortcuts');
    for (const entry of site?.links ?? []) addShortcut(list, entry);
    section.querySelector('button').onclick = () => addShortcut(list)?.focus();
    return section;
  }
  function readSite(role) {
    const section = sites.querySelector('[data-role="' + role + '"]');
    const read = row => ({ title: row.querySelector('[data-site-title]').value, url: row.querySelector('[data-site-url]').value,
      icon: row.querySelector('[data-site-icon]').value });
    const value = read(section);
    return value.url ? { ...value, links: [...section.querySelectorAll('.profile-shortcut')].map(read).filter(link => link.url) } : null;
  }
  function render(profile) {
    source = profile;
    custom.hidden = custom.disabled = !profile.custom;
    get('copy-rules-profile').hidden = profile.custom;
    const title = get('system-editor-title');
    title.dataset.pixelIcon = profile.icon;
    title.textContent = afterSetup ? 'Выбери НРИ-систему' : 'Правила кампании';
    if (profile.custom) {
      for (const key of ['unit', 'cell', 'health', 'resource', 'icon', 'engine', 'initiative', 'speed']) fields[key].value = profile[key];
      fields.title.value = profile.name === 'Своя система' ? '' : profile.name;
      fields.conditions.value = profile.conditions.map(entry => entry.name).join('\n');
      get('system-icon-preview').dataset.pixelIcon = profile.icon;
      attributes.replaceChildren();
      profile.fieldList.forEach(addAttribute);
      refreshInitiative(profile.initiativeField);
      sites.replaceChildren(website('reference', 'Справочник справа', profile.reference), website('sheets', 'Листы справа', profile.sheets));
    }
    tablesChanged = false;
    usingDefaults = profile.tableIds === null;
    renderTables();
  }
  function renderTables() {
    const extra = getState().customTables ?? [];
    const selected = new Set(RandomTables.tableChoices(usingDefaults ? { ...source, tableIds: null } : source, extra).map(table => table.id));
    tables.replaceChildren(...[...RandomTables.entries, ...extra].map(table => {
      const label = document.createElement('label'), box = document.createElement('input'), name = document.createElement('span');
      label.className = 'checkbox-label';
      box.type = 'checkbox'; box.value = table.id; box.checked = selected.has(table.id);
      name.dataset.pixelIcon = table.icon; name.textContent = table.title;
      label.append(box, name);
      return label;
    }));
  }
  tables.onchange = () => { tablesChanged = true; usingDefaults = false; };
  get('reset-profile-tables').onclick = () => { tablesChanged = false; usingDefaults = true; renderTables(); };
  function payload() {
    const tableIds = usingDefaults ? null : tablesChanged ? [...tables.querySelectorAll(':checked')].map(input => input.value) : source.tableIds;
    if (!source.custom) return RulesProfile.normalize({ id: source.id, tableIds });
    const conditions = fields.conditions.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return RulesProfile.normalize({ ...source, custom: true, name: fields.title.value, label: '',
      unit: fields.unit.value, cell: fields.cell.value, health: fields.health.value, resource: fields.resource.value,
      speed: fields.speed.value, icon: fields.icon.value, engine: fields.engine.value, initiative: fields.initiative.value,
      initiativeField: fields.initiativeField.value, dnd: source.dnd && !conditions.length, conditions, fieldList: readAttributeRows(),
      reference: readSite('reference'), sheets: readSite('sheets'), tableIds });
  }
  function blank() {
    return RulesProfile.normalize({ custom: true, id: crypto.randomUUID(), unit: 'м', cell: 1, speed: 6, dnd: false });
  }
  fields.custom.onchange = () => {
    const value = fields.custom.value;
    if (value === 'custom') return render(blank());
    if (value.startsWith('saved:')) {
      const profile = availableProfiles(source).find(entry => optionValue(entry) === value);
      if (profile) return render(profile);
    }
    const id = value === 'dnd' ? 'dnd-2014' : value;
    render(availableProfiles().find(entry => entry.id === id) ?? RulesProfile.normalize({ id, tableIds: getState().systemTables?.[id] }));
  };
  fields.icon.onchange = () => { get('system-icon-preview').dataset.pixelIcon = fields.icon.value; };
  fields.initiative.onchange = () => refreshInitiative();
  get('add-profile-field').onclick = () => addAttribute()?.focus();
  get('copy-rules-profile').onclick = () => {
    const draft = RulesProfile.normalize({ ...source, custom: true, id: crypto.randomUUID(), name: source.label || source.name });
    populateProfiles(draft);
    render(draft);
  };
  get('import-rules-profile').onclick = () => file.click();
  file.onchange = async () => {
    const input = file.files[0];
    file.value = '';
    if (!input || input.size > 200000) return toast('Размер JSON должен быть до 200 КБ');
    try {
      const data = JSON.parse(await input.text());
      if (!data || typeof data.name !== 'string') throw Error();
      const used = [...RulesProfile.presets, ...availableProfiles()].some(profile => profile.id === data.id);
      const id = typeof data.id === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(data.id) && !used ? data.id : crypto.randomUUID();
      const draft = RulesProfile.normalize({ ...data, id, custom: true });
      if (!dialog.open) return;
      populateProfiles(draft);
      render(draft);
    } catch { toast('Не удалось прочитать профиль НРИ'); }
  };
  get('export-rules-profile').onclick = () => {
    const data = payload();
    const link = document.createElement('a');
    const blob = new Blob([JSON.stringify({ ...data, custom: true }, null, 2)], { type: 'application/json' });
    link.href = URL.createObjectURL(blob);
    link.download = 'adventuricon-' + data.id + '.json';
    link.click();
    const address = link.href;
    setTimeout(() => URL.revokeObjectURL(address), 5000);
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (source.custom && fields.initiative.value === 'stat' && !fields.initiativeField.value) {
      toast('Выбери числовое поле для инициативы');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      if ((await dispatch('workspace:rules', payload(), editingContext))?.ok) {
        const done = afterSetup;
        afterSetup = null;
        closeDialog(dialog);
        done?.();
      }
    } finally { button.disabled = false; }
  };
  function open(onboarding) {
    afterSetup = onboarding;
    editingContext = context();
    const profile = getState().rules;
    get('system-welcome-hint').hidden = !onboarding;
    dialog.querySelector('[data-close-dialog]').hidden = !!onboarding;
    populateProfiles(profile);
    render(profile);
    openDialog(dialog.id);
  }
  dialog.addEventListener('cancel', event => { if (afterSetup) event.preventDefault(); });
  get('open-rules-settings').onclick = () => {
    closeDialog(get('screen-settings-dialog'));
    open();
  };
  return { open };
}

function createSystemChecks({ getRules, getActor, openDialog, playSound, toast }) {
  const get = id => document.getElementById(id);
  const form = get('system-check-form'), output = get('system-check-output');
  let rules;
  get('open-system-check').onclick = () => {
    rules = getRules();
    const { engine } = rules, fields = form.elements;
    form.reset();
    const enabled = {
      d20: ['modifier', 'edge'], degrees: ['modifier'], fate: ['modifier'], formula: ['formula', 'modifier'],
      hunger: ['pool', 'hunger'], wrath: ['pool'], 'pool-d10': ['pool', 'threshold', 'cancelOnes'], percentile: ['percentileDice'],
    }[engine] ?? [];
    for (const label of form.querySelectorAll('[data-check]')) label.hidden = !enabled.includes(label.dataset.check);
    fields.difficulty.min = ['fate', 'formula'].includes(engine) ? '-10' : '1';
    fields.difficulty.max = engine === 'percentile' ? '99' : '999';
    fields.difficulty.value = engine === 'percentile' ? 50 : enabled.includes('pool') ? 3 : engine === 'fate' ? 2 : 10;
    fields.hunger.value = RulesProfile.actorSheet(getActor(), rules).hunger ?? 1;
    get('system-difficulty-label').textContent = engine === 'percentile' ? 'Значение навыка' : 'Сложность';
    get('system-check-title').textContent = rules.label || rules.name;
    get('system-check-title').dataset.pixelIcon = rules.icon;
    output.replaceChildren();
    openDialog('system-check-dialog');
  };
  form.onsubmit = event => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(form));
    input.cancelOnes = form.elements.cancelOnes.checked;
    try {
      let rolled;
      if (rules.engine === 'formula') {
        const { total, groups } = AdventureDice.roll(input.formula);
        const modified = total + Number(input.modifier);
        rolled = { total: modified, degree: modified >= Number(input.difficulty) ? 'Успех' : 'Провал',
          faces: groups.flatMap(group => group.dice?.map(value => ({ value })) ?? []) };
      } else rolled = RulesProfile.check(rules, input);
      const verdict = document.createElement('strong');
      verdict.textContent = `${rolled.total} · ${rolled.degree}`;
      const dice = document.createElement('div');
      dice.className = 'system-dice-faces';
      for (const { value, special } of rolled.faces) {
        const chip = document.createElement('span');
        chip.toggleAttribute('data-special', !!special);
        if (special) chip.setAttribute('aria-label', (rules.engine === 'hunger' ? 'Голод' : 'Ярость') + ' ' + value);
        chip.textContent = value;
        dice.append(chip);
      }
      output.replaceChildren(verdict, dice);
      playSound();
    } catch (error) { toast(error.message); }
  };
}
