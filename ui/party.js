function createPartyTransfer({ getState, currentContext, openDialog, closeDialog, dispatch, preview, sceneOpened, assetURL, toast }) {
  const get = id => document.getElementById(id);
  const dialog = get('party-dialog'), source = get('party-source'), target = get('party-target');
  const list = get('party-list'), status = get('party-status'), apply = get('party-apply'), refresh = get('party-refresh');
  const option = item => new Option(item.title, item.id);
  let request = 0, context, scene, roster, busy = false;
  function label(name, value) {
    const node = document.createElement(name);
    node.textContent = value;
    return node;
  }
  function stats(actor) {
    const effects = actor.effects.map(effect => effect.name + (effect.rounds ? ' · ' + effect.rounds + ' р.' : ''));
    const { health, resource } = getState().rules;
    const reserve = actor.maxResource ? actor.resource + '/' + actor.maxResource + ' ' + (resource || 'ресурса') : '';
    return [actor.hp + '/' + actor.maxHp + ' ' + (health || 'ХП'), reserve, ...effects].filter(Boolean).join(' · ');
  }
  function render() {
    const seen = new Map();
    const names = new Map();
    for (const actor of roster.targets) names.set(actor.name, (names.get(actor.name) || 0) + 1);
    const targets = roster.targets.map(actor => {
      const index = (seen.get(actor.name) || 0) + 1;
      seen.set(actor.name, index);
      return { ...actor, title: actor.name + (names.get(actor.name) > 1 ? ' · №' + index : '') };
    });
    const targetById = new Map(targets.map(actor => [actor.id, actor]));
    const lines = roster.members.map(actor => {
      const row = document.createElement('div');
      row.className = 'party-member';
      const portrait = actor.image ? document.createElement('img') : label('span', actor.name.slice(0, 1));
      portrait.className = 'party-avatar';
      if (actor.image) { portrait.alt = ''; portrait.src = assetURL(actor.image, true); portrait.loading = 'lazy'; }
      const info = document.createElement('div'), selection = document.createElement('div');
      info.append(label('strong', actor.name), label('small', (actor.role === 'ally' ? 'Союзник · ' : '') + stats(actor)));
      const select = document.createElement('select'), hint = document.createElement('small');
      select.setAttribute('aria-label', 'Перенести ' + actor.name);
      select.dataset.source = actor.id;
      select.add(new Option('Пропустить', ''));
      select.add(new Option('＋ Новая копия в трекере', '+'));
      for (const other of targets) if (other.role === actor.role) select.add(option(other));
      select.value = actor.match ?? '';
      const describe = () => {
        const selected = targetById.get(select.value);
        const before = selected && stats(selected), after = stats(actor);
        hint.textContent = selected ? before === after ? 'Состояние совпадает' : 'Было · ' + before
          : select.value ? 'Без жетона и инициативы' : 'Без изменений';
        hint.title = selected ? 'Перед переносом · ' + before + '\nПосле переноса · ' + after : '';
        row.classList.toggle('is-chosen', !!select.value);
      };
      describe();
      select.onchange = () => { describe(); update(); };
      selection.append(select, hint);
      row.append(portrait, info, selection);
      return row;
    });
    list.replaceChildren(...lines);
    update();
  }
  function update() {
    const used = new Set(), pairs = [];
    let conflict = false;
    for (const select of list.querySelectorAll('select')) {
      const to = select.value;
      const duplicate = to && to !== '+' && used.has(to);
      if (duplicate) conflict = true;
      select.setAttribute('aria-invalid', String(!!duplicate));
      if (!to) continue;
      used.add(to);
      pairs.push({ from: select.dataset.source, to: to === '+' ? null : to });
    }
    const created = pairs.filter(pair => !pair.to).length;
    status.textContent = !roster.members.length ? 'В этом бою нет персонажей игроков или союзников.'
      : conflict ? 'Один герой выбран дважды. Укажи для каждого отдельную цель.'
      : !pairs.length ? 'Выбери героя в правом столбце или создай копию. Противники остаются в своём бою.'
      : 'Обновить · ' + (pairs.length - created) + '   /   Создать · ' + created;
    apply.disabled = busy || conflict || !pairs.length;
    return pairs;
  }
  async function load() {
    const serial = ++request;
    list.replaceChildren();
    roster = null;
    apply.disabled = true;
    if (!source.value || !target.value) {
      status.textContent = 'Для переноса понадобится второй бой. Создай его в трекере кнопкой «＋».';
      return;
    }
    status.textContent = 'Сверяем участников…';
    const result = await preview({ ...context, sourceId: source.value, targetId: target.value });
    if (!dialog.open || serial !== request) return;
    if (!result.ok) { status.textContent = result.error; return; }
    roster = result.party;
    render();
  }
  function open(entry) {
    const state = getState();
    context = currentContext();
    scene = entry;
    const dest = entry?.battleId ?? state.activeBattleId;
    target.replaceChildren(...state.battleChoices.filter(item => item.id === dest).map(option));
    source.replaceChildren(...state.battleChoices.filter(item => item.id !== dest).map(option));
    if (entry) source.value = state.activeBattleId;
    source.disabled = !!entry || !source.options.length;
    apply.textContent = entry ? 'Перенести и открыть сцену' : 'Перенести';
    openDialog(dialog.id);
    load();
  }
  source.onchange = refresh.onclick = load;
  dialog.addEventListener('close', () => { request++; roster = null; list.replaceChildren(); });
  get('open-party').onclick = () => open();
  apply.onclick = async () => {
    if (!roster || busy) return;
    const pairs = update();
    if (apply.disabled) return;
    busy = true;
    const { sourceId, targetId, version } = roster;
    const party = { sourceId, targetId, version, pairs };
    const entry = scene;
    const serial = request;
    refresh.disabled = apply.disabled = source.disabled = true;
    const result = await dispatch(entry ? 'scene:open' : 'party:import', entry ? { id: entry.id, party } : { party }, context);
    busy = refresh.disabled = false;
    if (dialog.open && serial === request) {
      source.disabled = !!entry;
      if (!result.ok) { status.textContent = result.error; return; }
      closeDialog(dialog);
    }
    if (result.ok) {
      if (entry) sceneOpened(entry);
      toast('Перенесено участников · ' + pairs.length);
    }
  };
  return open;
}
