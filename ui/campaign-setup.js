function createCampaignSetup({ getState, dispatch, context, openDialog, closeDialog }) {
  const get = id => document.getElementById(id);
  const sitesForm = get('site-settings-form');
  const list = get('configured-sites'), add = get('add-configured-site');
  let editingContext;
  const refreshRows = () => {
    add.disabled = list.children.length >= 8;
    [...list.children].forEach((row, i, rows) => {
      row.querySelector('[data-site-up]').disabled = i === 0;
      row.querySelector('[data-site-down]').disabled = i + 1 === rows.length;
    });
  };
  function addSite({ title = '', url = '' } = {}) {
    const row = document.createElement('div');
    row.className = 'site-setting-row';
    row.innerHTML = `<label>Название<input name="site-title" maxlength="50"></label>
      <label>HTTPS-адрес<input name="site-url" type="url" required maxlength="4096" placeholder="https://"></label>
      <div class="session-actions">
        <button type="button" data-site-up aria-label="Выше">↑</button>
        <button type="button" data-site-down aria-label="Ниже">↓</button>
        <button type="button" data-site-remove data-pixel-icon="trash">Удалить</button>
      </div>`;
    row.querySelector('[name="site-title"]').value = title;
    const urlField = row.querySelector('[name="site-url"]');
    urlField.value = url;
    urlField.oninput = () => urlField.setCustomValidity('');
    list.append(row);
    refreshRows();
    return urlField;
  }
  list.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const row = button.closest('.site-setting-row');
    if (button.hasAttribute('data-site-up') && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
    if (button.hasAttribute('data-site-down') && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
    if (button.hasAttribute('data-site-remove')) row.remove();
    refreshRows();
  };
  add.onclick = () => addSite().focus();
  function open(id) {
    editingContext = context();
    closeDialog(get('screen-settings-dialog'));
    openDialog(id);
  }
  get('open-site-settings').onclick = () => {
    const { sites, showRules, showSheets } = getState().sites;
    sitesForm.elements.showRules.checked = showRules;
    sitesForm.elements.showSheets.checked = showSheets;
    list.replaceChildren();
    for (const site of sites) addSite(site);
    refreshRows();
    open('site-settings-dialog');
  };
  sitesForm.onsubmit = async event => {
    event.preventDefault();
    const sites = [], used = new Set();
    for (const row of list.children) {
      const field = row.querySelector('[name="site-url"]');
      try {
        const address = new URL(field.value.trim());
        if (address.protocol !== 'https:' || address.username || address.password) throw new Error();
        if (used.has(address.href)) {
          field.setCustomValidity('Этот адрес уже добавлен');
          return field.reportValidity();
        }
        used.add(address.href);
        sites.push({ title: row.querySelector('[name="site-title"]').value, url: address.href });
      } catch {
        field.setCustomValidity('Укажи HTTPS-адрес без логина и пароля');
        return field.reportValidity();
      }
    }
    const { showRules, showSheets } = sitesForm.elements;
    if ((await dispatch('workspace:sites', { sites, showRules: showRules.checked, showSheets: showSheets.checked }, editingContext))?.ok) {
      closeDialog(get('site-settings-dialog'));
    }
  };
}
