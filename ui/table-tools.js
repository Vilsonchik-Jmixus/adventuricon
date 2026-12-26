function createTableTools({ getState, dispatch, context, openDialog, closeDialog, toast, playSound, note, follow, openSource }) {
  const get = id => document.getElementById(id);
  const panel = get('random-tables'), options = get('table-options'), article = get('table-current');
  const query = get('table-search'), pack = get('table-pack'), die = get('table-die'), result = get('table-result');
  const results = get('table-results'), editor = get('table-editor'), form = get('table-editor-form'), rows = get('custom-table-rows');
  const draws = new Map(), dieByTable = new Map();
  let selected, selectedKey, displayed, editContext, editing, campaign;
  const roll = max => Math.floor(Math.random() * max) + 1;
  const custom = () => getState().customTables ?? [];
  const tables = () => pack.value === 'all' ? [...RandomTables.entries, ...custom()] : RandomTables.tableChoices(getState().rules, custom());
  const searchKey = value => value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const noRepeat = get('table-no-repeat');
  function availableRows() {
    const used = noRepeat.checked && draws.get(selected.id)?.used;
    const rows = selected.rows.map((row, index) => ({ ...row, index }));
    return used?.size && used.size < rows.length ? rows.filter(row => !used.has(row.index)) : rows;
  }
  function drawRows() {
    if (!selected) return;
    const size = RandomTables.diceSize(die.value, selected.rows.length);
    const outcomes = RandomTables.distribution(availableRows(), size);
    results.replaceChildren(...outcomes.map(row => {
      const item = document.createElement('li'), range = document.createElement('strong');
      range.textContent = (row.start === row.end ? String(row.start) : row.start + '–' + row.end) + ' · ';
      item.append(range, document.createTextNode(row.content));
      return item;
    }));
  }
  function select(table) {
    if (selected === table) return;
    const key = table?.group === 'user' ? JSON.stringify(table) : table?.id;
    selected = table;
    if (key && key === selectedKey) return;
    selectedKey = key;
    displayed = null;
    result.hidden = true;
    article.hidden = !table;
    if (!table) return;
    get('table-title').textContent = table.title;
    get('table-title').dataset.pixelIcon = table.icon;
    get('table-edit').hidden = table.group !== 'user';
    get('table-source').hidden = !table.source;
    if (draws.get(table.id)?.key !== key) draws.delete(table.id);
    die.min = Math.max(8, table.rows.length);
    die.value = RandomTables.diceSize(dieByTable.get(table.id) ?? table.dice, table.rows.length);
    drawRows();
  }
  function render() {
    if (panel.hidden || !getState()) return;
    if (campaign !== context().expectedCampaignId) {
      campaign = context().expectedCampaignId;
      select(null);
      draws.clear();
      dieByTable.clear();
    }
    const needle = searchKey(query.value);
    const all = tables().filter(table => !needle || searchKey(table.title + ' ' + (RandomTables.groups[table.group] ?? 'Свои')).includes(needle));
    select(all.find(table => table.id === selected?.id) ?? all[0]);
    options.replaceChildren(...all.map(table => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.selectRandomTable = table.id;
      button.dataset.pixelIcon = table.icon;
      button.setAttribute('aria-pressed', String(table.id === selected?.id));
      button.textContent = table.title;
      return button;
    }));
    if (!all.length) options.textContent = 'Для этого фильтра таблиц пока нет.';
  }
  options.onclick = event => {
    const button = event.target.closest('[data-select-random-table]');
    if (!button) return;
    select(tables().find(table => table.id === button.dataset.selectRandomTable));
    for (const tile of options.children) tile.setAttribute('aria-pressed', String(tile === button));
  };
  query.oninput = pack.onchange = render;
  noRepeat.onchange = drawRows;
  get('table-source').onclick = () => { if (selected?.source) openSource(selected.id); };
  die.onchange = () => {
    die.value = RandomTables.diceSize(die.value, selected.rows.length);
    dieByTable.set(selected.id, Number(die.value));
    drawRows();
  };
  get('table-roll').onclick = () => {
    die.value = RandomTables.diceSize(die.value, selected.rows.length);
    dieByTable.set(selected.id, Number(die.value));
    if (noRepeat.checked) {
      const drawn = draws.get(selected.id);
      if (!drawn || drawn.used.size >= selected.rows.length) draws.set(selected.id, { key: selectedKey, used: new Set() });
    }
    const remaining = availableRows();
    const size = Number(die.value), number = roll(size);
    const ranges = RandomTables.distribution(remaining, size);
    const pick = ranges.find(row => number >= row.start && number <= row.end);
    displayed = { ...pick, number, size };
    if (noRepeat.checked) draws.get(selected.id).used.add(pick.index);
    get('table-roll-value').textContent = `1d${size} → ${number}`;
    get('table-result-text').textContent = displayed.content;
    const next = get('table-follow');
    next.hidden = !displayed.kind || !displayed.ref;
    next.textContent = displayed.kind === 'npc' ? 'Добавить NPC в бой' : 'Открыть сцену';
    next.dataset.pixelIcon = displayed.kind === 'npc' ? 'people' : 'scene';
    result.hidden = false;
    result.scrollIntoView({ block: 'nearest' });
    get('table-note').disabled = false;
    drawRows();
    playSound();
  };
  get('table-note').onclick = async event => {
    if (!displayed) return;
    const button = event.currentTarget;
    const rolled = displayed;
    button.disabled = true;
    if (!await note(selected.title, rolled.content)) button.disabled = false;
  };
  get('table-follow').onclick = () => { if (displayed?.ref) follow(displayed.kind, displayed.ref); };
  form.elements.icon.replaceChildren(...Object.entries(RulesProfile.icons).map(([id, name]) => new Option(name, id)));
  function addRow(row = {}) {
    if (rows.children.length >= 30) return;
    const item = document.createElement('div');
    item.className = 'table-edit-row form-grid';
    item.innerHTML = `<label class="table-outcome">Результат<input data-outcome required maxlength="420"></label>
      <label>Вес<input data-weight type="number" min="1" max="100" required></label>
      <label>Связь<select data-target></select></label>
      <button type="button" aria-label="Убрать результат" data-pixel-icon="trash"></button>`;
    item.querySelector('[data-outcome]').value = row.content ?? '';
    item.querySelector('[data-weight]').value = row.weight ?? 1;
    const targets = item.querySelector('[data-target]');
    targets.append(new Option('Без связи', ''),
      ...getState().scenes.map(scene => new Option('Сцена · ' + scene.title, 'scene:' + scene.id)),
      ...getState().library.map(actor => new Option('NPC · ' + actor.name, 'npc:' + actor.id)));
    if (row.ref) targets.value = row.kind + ':' + row.ref;
    item.querySelector('button').onclick = () => item.remove();
    rows.append(item);
    return item.querySelector('[data-outcome]');
  }
  function edit(table) {
    editing = table;
    editContext = context();
    form.elements.title.value = table?.title ?? '';
    form.elements.dice.value = table?.dice ?? 20;
    form.elements.icon.value = table?.icon ?? 'table';
    rows.replaceChildren();
    for (const row of table?.rows ?? [{}]) addRow(row);
    get('table-delete').hidden = !table;
    openDialog(editor.id);
  }
  get('table-new').onclick = () => edit();
  get('table-edit').onclick = () => edit(selected);
  get('table-add-row').onclick = () => addRow()?.focus();
  get('table-delete').onclick = async () => {
    if (!editing || !await askConfirmation('Удалить эту таблицу?')) return;
    if ((await dispatch('table:remove', { id: editing.id }, editContext))?.ok) {
      closeDialog(editor);
      render();
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!rows.children.length) return toast('Добавь хотя бы один результат');
    const tableRows = [...rows.children].map(element => {
      const [kind, ref] = element.querySelector('[data-target]').value.split(':');
      return { content: element.querySelector('[data-outcome]').value, weight: Number(element.querySelector('[data-weight]').value), kind, ref };
    });
    const existing = editing?.id;
    const response = await dispatch('table:save', { id: existing, title: form.elements.title.value,
      icon: form.elements.icon.value, dice: Number(form.elements.dice.value), rows: tableRows }, editContext);
    if (response?.ok) {
      if (existing) {
        draws.delete(existing);
        dieByTable.delete(existing);
        select(null);
      }
      closeDialog(editor);
      pack.value = 'all';
      query.value = '';
      select(custom().find(table => table.id === response.id));
      render();
    }
  };
  return { render };
}
