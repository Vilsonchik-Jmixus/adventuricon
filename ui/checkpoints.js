function createCheckpoints({ currentContext, getCampaigns, campaign, openDialog, closeDialog, toast }) {
  const get = id => document.getElementById(id);
  const dialog = get('checkpoint-dialog'), list = get('checkpoint-list');
  const input = get('checkpoint-name'), form = get('checkpoint-form'), status = get('checkpoint-status');
  const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
  const units = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  let active, busy = false;
  function button(title, icon, action) {
    const node = document.createElement('button');
    node.type = 'button';
    if (icon) node.dataset.pixelIcon = icon;
    node.textContent = title;
    node.onclick = action;
    return node;
  }
  function render(entries) {
    list.replaceChildren(...entries.map(entry => {
      const row = document.createElement('section'), info = document.createElement('div');
      const heading = document.createElement('strong'), detail = document.createElement('small');
      heading.textContent = entry.name;
      const size = entry.size < 1048576 ? units.format(entry.size / 1024) + ' КБ' : units.format(entry.size / 1048576) + ' МБ';
      detail.textContent = [date.format(entry.created), size, entry.map, entry.battle].filter(Boolean).join(' · ');
      info.append(heading, detail);
      const restore = button('Открыть копию', 'undo', () => confirmRow(true));
      const remove = button('', 'trash', () => confirmRow(false));
      remove.className = 'icon-button';
      remove.title = 'Удалить точку «' + entry.name + '»';
      remove.setAttribute('aria-label', remove.title);
      const actions = document.createElement('div');
      actions.className = 'checkpoint-actions';
      function normal() {
        actions.replaceChildren(restore, remove);
        detail.hidden = false;
      }
      function confirmRow(copy) {
        const cancel = button('Отмена', null, normal);
        const confirm = button(copy ? 'Восстановить' : 'Удалить', null, () => request(copy ? 'restore' : 'remove', { id: entry.id }));
        confirm.className = copy ? 'primary-button' : 'danger';
        const question = document.createElement('span');
        question.textContent = copy ? 'Открыть отдельную кампанию? Показ по сети остановится.' : 'Удалить эту точку безвозвратно?';
        actions.replaceChildren(question, cancel, confirm);
        detail.hidden = true;
        cancel.focus();
      }
      normal();
      row.append(info, actions);
      return row;
    }));
    if (!entries.length) list.append('Здесь появятся сохранённые версии этой кампании.');
  }
  async function request(action, payload) {
    if (busy) return;
    busy = true;
    const message = { list: 'Читаем список…', save: 'Сохраняем файлы кампании…', restore: 'Открываем копию…', remove: 'Удаляем точку…' };
    status.textContent = message[action];
    dialog.setAttribute('aria-busy', 'true');
    form.inert = list.inert = true;
    try {
      const response = await campaign({ action: 'checkpoint-' + action, expectedCampaignId: active, ...payload });
      if (!response.ok) { status.textContent = response.error; return; }
      if (action === 'restore') {
        if (dialog.open) closeDialog(dialog);
        if (get('campaign-dialog').open) closeDialog(get('campaign-dialog'));
        toast('Открыта копия. Исходная кампания сохранена.');
        return;
      }
      if (!dialog.open || active !== currentContext().expectedCampaignId) return;
      render(response.entries);
      status.textContent = action === 'save' ? 'Точка сохранена' : action === 'remove' ? 'Точка удалена' : '';
      if (action === 'save') { input.value = ''; list.scrollTop = 0; }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      dialog.removeAttribute('aria-busy');
      form.inert = list.inert = false;
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!input.value.trim()) { input.focus(); return; }
    request('save', { name: input.value.trim() });
  };
  function open() {
    active = currentContext().expectedCampaignId;
    get('checkpoint-campaign').textContent = getCampaigns().find(item => item.id === active)?.name;
    input.value = '';
    list.replaceChildren();
    openDialog(dialog.id);
    request('list').then(() => { if (dialog.open) input.focus(); });
  }
  get('open-checkpoints').onclick = open;
  return open;
}
