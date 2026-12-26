function createSessionTools({ openParty, openCheckpoints, checkCampaign, openPage, getState, getCampaigns, dispatch, campaign, openDialog, closeDialog, askText, showNote,
  present, imageURL, assetURL, previewMap }) {
  const get = id => document.getElementById(id);
  const campaignDialog = get('campaign-dialog'), scenesDialog = get('session-scenes');
  const campaignSelect = get('campaign-select'), campaignStatus = get('campaign-status');
  const scenes = get('session-scene-list'), sceneEditor = get('session-scene-edit'), form = get('session-scene-form');
  const preparationScene = get('preparation-scene'), preparationOpen = get('preparation-open-scene');
  const readyKeys = ['map', 'battle', 'music', 'notes'];
  const queue = get('scene-show-queue'), addSource = get('scene-show-source');
  const showMenu = get('scene-presentation'), showButton = get('open-scene-presentation');
  const nextImage = get('next-show-image'), nextButton = get('present-next-scene-image');
  let editingScene, draftQueue = [], editorItems, activeShow, aheadImage, presenting = false;
  const sound = get('scene-sound-options');
  const preset = form.elements.soundEnabled;
  const ambient = SoundLibrary.pads.filter(([, , loop]) => loop);
  for (const [id, name] of ambient) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'ambient';
    input.value = id;
    label.append(input, name);
    get('scene-ambient-loops').append(label);
  }
  preset.onchange = () => { sound.hidden = !preset.checked; };
  for (const slider of sound.querySelectorAll('input[type=range]')) {
    slider.oninput = () => { slider.nextElementSibling.value = slider.value + '%'; };
  }

  function renderCampaigns() {
    const { profiles, active } = getCampaigns();
    if (!profiles) return;
    campaignSelect.replaceChildren(...profiles.map(profile => new Option(profile.name, profile.id)));
    campaignSelect.value = active;
    get('open-campaigns').title = profiles.find(profile => profile.id === active)?.name ?? 'Кампании';
  }
  async function changeCampaign(action, extra = {}) {
    const buttons = [...campaignDialog.querySelectorAll('button:not([data-close-dialog]), select')];
    buttons.forEach(button => { button.disabled = true; });
    campaignStatus.hidden = false;
    campaignStatus.textContent = action.startsWith('export') ? 'Подготовка архива…' : action.startsWith('import') ? 'Импорт…' : 'Сохранение…';
    try {
      const response = await campaign({ action, ...extra });
      campaignStatus.textContent = response?.error ?? (response?.ok ? (action.startsWith('export') ? 'Архив сохранён' : 'Готово') : '');
    } catch (error) {
      campaignStatus.textContent = error.message;
    } finally {
      buttons.forEach(button => { button.disabled = false; });
      campaignStatus.hidden = !campaignStatus.textContent;
      renderCampaigns();
    }
  }
  get('open-campaigns').onclick = () => { renderCampaigns(); openDialog(campaignDialog.id); };
  const checkDialog = get('campaign-check-dialog'), report = get('campaign-check-status');
  const metrics = get('campaign-check-metrics'), issues = get('campaign-check-list'), again = get('campaign-check-refresh');
  let checkId = 0;
  async function check() {
    const expectedCampaignId = getCampaigns().active;
    const revision = ++checkId;
    again.disabled = true;
    report.textContent = 'Проверяем кампанию…';
    metrics.replaceChildren();
    issues.replaceChildren();
    const response = await checkCampaign({ expectedCampaignId });
    if (revision !== checkId || !checkDialog.open || expectedCampaignId !== getCampaigns().active) return;
    again.disabled = false;
    if (!response.ok) { report.textContent = response.error; return; }
    const result = response.report;
    report.textContent = result.count ? 'Замечания · ' + result.count : 'Пропавших файлов и ссылок не найдено';
    for (const [title, key] of [['Сцены', 'scenes'], ['Страницы', 'pages'], ['Ссылки', 'references'], ['Файлы', 'files']]) {
      const field = document.createElement('span'), number = document.createElement('strong');
      number.textContent = result[key];
      field.append(number, title);
      metrics.append(field);
    }
    for (const issue of result.issues) {
      const row = document.createElement('div'), label = document.createElement('div'), title = document.createElement('strong');
      title.textContent = issue.title;
      label.append(title, document.createElement('br'), issue.message);
      row.append(label);
      if (issue.asset) {
        const replace = document.createElement('button');
        const detail = document.createElement('small');
        detail.textContent = issue.uses === 1 ? 'Выбери файл с компьютера.' :
          'Выбранный файл заменит сразу все вхождения (' + issue.uses + ').';
        label.append(detail);
        replace.type = 'button';
        replace.dataset.pixelIcon = 'folder';
        replace.textContent = 'Найти файл';
        replace.title = 'Добавить файл с компьютера во все места этой кампании, где он пропал';
        replace.onclick = async () => {
          const message = report.textContent;
          again.disabled = true;
          issues.inert = true;
          report.textContent = 'Ищем файл для «' + issue.title + '»…';
          try {
            const response = await campaign({ action: 'repair-media', id: issue.asset, uses: issue.uses, expectedCampaignId });
            if (!checkDialog.open || revision !== checkId) return;
            if (response.canceled) report.textContent = message;
            else if (!response.ok) report.textContent = response.error;
            else await check();
          } finally {
            issues.inert = false;
            again.disabled = false;
          }
        };
        row.append(replace);
      }
      if (issue.kind) {
        const fix = document.createElement('button');
        fix.type = 'button';
        fix.dataset.pixelIcon = 'pen';
        fix.textContent = 'Открыть';
        fix.onclick = () => {
          closeDialog(checkDialog);
          if (campaignDialog.open) closeDialog(campaignDialog);
          if (issue.kind === 'page') return openPage(issue.id);
          if (issue.kind === 'note') return showNote(issue.id);
          const entry = getState().scenes.find(item => item.id === issue.id);
          if (entry) editScene(entry);
        };
        row.append(fix);
      }
      issues.append(row);
    }
    if (result.issues.length < result.count) issues.append('Показаны первые ' + result.issues.length + ' замечаний.');
  }
  get('open-campaign-check').onclick = () => { openDialog(checkDialog.id); check(); };
  again.onclick = check;
  get('campaign-check-save').onclick = () => { closeDialog(checkDialog); openCheckpoints(); };
  campaignSelect.onchange = () => changeCampaign('select', { id: campaignSelect.value });
  for (const action of ['create', 'rename']) get('campaign-' + action).onclick = () => {
    const { profiles, active } = getCampaigns();
    closeDialog(campaignDialog);
    askText(action === 'create' ? 'Создать кампанию' : 'Переименовать кампанию', 'Название', '', async name => {
      openDialog(campaignDialog.id);
      await changeCampaign(action, { id: active, name });
    }, 'Сохранить', action === 'rename' ? profiles.find(profile => profile.id === active)?.name : '');
  };
  for (const action of ['export', 'import']) get('campaign-' + action).onclick = () => changeCampaign(action);
  get('campaign-import-bundle').onclick = () => changeCampaign('import-bundle');
  const bundleKind = get('bundle-kind'), bundleItems = get('bundle-items'), bundleButton = get('save-bundle');
  bundleItems.onchange = () => { bundleButton.disabled = !bundleItems.querySelector(':checked'); };
  function renderBundleItems() {
    const state = getState();
    const items = { scene: state.scenes, map: state.mapChoices, npc: state.library }[bundleKind.value];
    bundleItems.replaceChildren(...items.map(item => {
      const label = document.createElement('label'), check = document.createElement('input');
      check.type = 'checkbox';
      check.value = item.id;
      check.name = 'item';
      label.append(check, item.title ?? item.name);
      return label;
    }));
    if (!items.length) bundleItems.textContent = 'Здесь пока нет материалов.';
    bundleItems.onchange();
  }
  bundleKind.onchange = renderBundleItems;
  get('campaign-export-bundle').onclick = () => {
    renderBundleItems();
    closeDialog(campaignDialog);
    openDialog('bundle-dialog');
  };
  get('bundle-form').onsubmit = async event => {
    event.preventDefault();
    const ids = new FormData(event.currentTarget).getAll('item');
    if (!ids.length) return;
    closeDialog(get('bundle-dialog'));
    openDialog(campaignDialog.id);
    await changeCampaign('export-bundle', { kind: bundleKind.value, ids });
  };

  const mapEntry = { source: 'map', id: null, title: 'Вернуть карту' };
  const showKey = item => item.source + ':' + (item.id ?? '');
  function showItem(state, ref) {
    if (ref.source === 'map') return mapEntry;
    if (ref.source === 'location') return Locations.get(ref.id);
    if (ref.source === 'gallery') return state.gallery.find(item => item.id === ref.id);
    if (ref.source === 'portrait') {
      for (const roster of Object.values(state.battlePortraits)) {
        const actor = roster.find(item => item.id === ref.id);
        if (actor) return actor;
      }
    }
    return null;
  }
  function renderShowChoices() {
    const state = getState(), battleId = form.elements.battleId.value || state.activeBattleId;
    const previous = addSource.value;
    const choices = [
      { title: 'Карта', items: [mapEntry] },
      { title: 'Галерея', items: state.gallery.map(item => ({ ...item, source: 'gallery' })) },
      { title: 'Портреты боя сцены', items: (state.battlePortraits[battleId] ?? []).map(item => ({ ...item, source: 'portrait' })) },
      ...Locations.groups.map(group => ({ title: group.title, items: group.scenes.map(item => ({ ...item, source: 'location' })) })),
    ];
    editorItems = new Map(choices.flatMap(group => group.items.map(item => [showKey(item), item])));
    addSource.replaceChildren(...choices.filter(group => group.items.length).map(group => {
      const options = document.createElement('optgroup');
      options.label = group.title;
      options.append(...group.items.map(item => new Option(item.title, showKey(item))));
      return options;
    }));
    if (editorItems.has(previous)) addSource.value = previous;
  }
  form.elements.battleId.onchange = renderShowChoices;
  function renderQueue(keep) {
    const state = getState();
    queue.replaceChildren(...draftQueue.map((entry, index) => {
      const row = document.createElement('li'), title = document.createElement('strong');
      const caption = document.createElement('input'), buttons = document.createElement('div');
      title.textContent = showItem(state, entry)?.title ?? 'Изображение недоступно';
      caption.disabled = entry.source === 'map';
      caption.maxLength = 100;
      caption.placeholder = 'Подпись для игроков';
      caption.setAttribute('aria-label', 'Подпись к «' + title.textContent + '»');
      caption.value = entry.caption ?? '';
      caption.oninput = () => { entry.caption = caption.value; };
      for (const [label, icon, change] of [['Выше', 'turn', -1], ['Ниже', 'turn', 1], ['Убрать', 'trash', 0]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.pixelIcon = icon;
        if (change) button.dataset.orderDelta = String(change);
        button.title = button.ariaLabel = label;
        button.disabled = Boolean(change && !draftQueue[index + change]);
        button.onclick = () => {
          if (change) [draftQueue[index + change], draftQueue[index]] = [draftQueue[index], draftQueue[index + change]];
          else draftQueue.splice(index, 1);
          renderQueue(change ? index + change : Math.min(index, draftQueue.length - 1));
        };
        buttons.append(button);
      }
      row.append(title, caption, buttons);
      return row;
    }));
    get('scene-show-add').disabled = draftQueue.length >= 30;
    if (keep >= 0) queue.children[keep]?.querySelector('button:not(:disabled)')?.focus();
  }
  get('scene-show-add').onclick = () => {
    const item = editorItems.get(addSource.value);
    if (item && draftQueue.length < 30) {
      draftQueue.push({ source: item.source, id: item.id, caption: '' });
      renderQueue();
    }
  };
  function selectedShow() {
    if (!activeShow || activeShow.campaign !== getCampaigns().active) return null;
    const scene = getState().scenes.find(entry => entry.id === activeShow.id);
    // Keep cue numbers stable during a running show. Deleted pictures are
    // skipped in place. A restart picks up the cleaned list.
    return scene && { ...scene, showQueue: activeShow.queue };
  }
  function nextShowItem(entry, state) {
    const queue = entry?.showQueue ?? [];
    for (let index = activeShow?.step ?? 0; index < queue.length; index++) {
      const ref = queue[index], item = showItem(state, ref);
      if (item) return { index, ref, item };
    }
    return null;
  }
  function renderPresentationQueue() {
    const entry = selectedShow();
    showButton.hidden = !entry?.showQueue?.length;
    if (showButton.hidden) {
      if (showMenu.matches(':popover-open')) showMenu.hidePopover();
      nextImage.removeAttribute('src');
      aheadImage = null;
      return;
    }
    const next = nextShowItem(entry, getState());
    get('active-show-title').textContent = entry.title;
    get('active-show-step').textContent = (next?.index ?? entry.showQueue.length) + ' / ' + entry.showQueue.length;
    get('next-show-name').textContent = next?.item.title ??
      (activeShow.step === entry.showQueue.length ? 'Все материалы показаны' : 'Доступных материалов больше нет');
    const image = next && { ...next.ref, ...next.item };
    const url = image?.image ? imageURL(image, true) : '';
    nextImage.hidden = !url;
    if (url && nextImage.getAttribute('src') !== url) nextImage.src = url;
    if (!url) nextImage.removeAttribute('src');
    const full = url ? imageURL(image) : null;
    if (full && aheadImage?.src !== full) {
      aheadImage = new Image();
      aheadImage.decoding = 'async';
      aheadImage.src = full;
    } else if (!full) aheadImage = null;
    nextButton.disabled = presenting || !next;
  }
  nextButton.onclick = async () => {
    const current = activeShow, next = nextShowItem(selectedShow(), getState());
    if (!next || presenting) return;
    presenting = true;
    nextButton.disabled = true;
    try { if (await present(next.ref) && activeShow === current) current.step = next.index + 1; }
    finally { presenting = false; renderPresentationQueue(); }
  };
  get('restart-scene-show').onclick = () => {
    const entry = selectedShow() && getState().scenes.find(scene => scene.id === activeShow.id);
    if (entry) activeShow = { ...activeShow, queue: entry.showQueue, step: 0 };
    renderPresentationQueue();
  };
  get('return-scene-map').onclick = () => present({ source: 'map' });

  function editScene(entry) {
    const state = getState();
    editingScene = entry?.id;
    form.elements.title.value = entry?.title ?? '';
    const fields = [
      ['mapId', state.mapChoices, 'Текущая карта', state.activeMapId],
      ['battleId', state.battleChoices, 'Текущий бой', state.activeBattleId],
      ['trackId', state.music.tracks, 'Без музыки', state.music.current],
      ['noteId', state.story.notes, 'Без заметки', ''],
    ];
    for (const [key, options, empty, current] of fields) {
      const select = form.elements[key];
      select.replaceChildren(new Option(empty, ''), ...options.map(item => new Option(item.title, item.id)));
      select.value = (entry ? entry[key] : current) ?? '';
    }
    preset.checked = Boolean(entry?.sound);
    preset.onchange();
    form.elements.musicVolume.value = Math.round((entry?.sound?.musicVolume ?? state.music.volume) * 100);
    form.elements.ambientVolume.value = Math.round((entry?.sound?.ambientVolume ?? 1) * 100);
    form.elements.musicLoop.checked = entry?.sound?.loop ?? state.music.loop;
    for (const input of sound.querySelectorAll('[name=ambient]')) input.checked = entry?.sound?.loops.includes(input.value) ?? false;
    for (const slider of sound.querySelectorAll('input[type=range]')) slider.oninput();
    for (const key of readyKeys) form.elements['ready-' + key].checked = entry?.ready?.[key] === true;
    renderShowChoices();
    draftQueue = (entry?.showQueue ?? []).map(item => ({ ...item }));
    renderQueue();
    get('delete-session-scene').hidden = !entry;
    closeDialog(scenesDialog);
    openDialog(sceneEditor.id);
  }
  function renderScenes() {
    const state = getState();
    scenes.replaceChildren(...state.scenes.map(entry => {
      const row = document.createElement('div');
      row.className = 'session-scene';
      const title = document.createElement('button'), edit = document.createElement('button');
      title.type = edit.type = 'button';
      title.textContent = entry.title;
      const ready = readyKeys.filter(key => entry.ready?.[key]).length;
      title.title = ready ? 'Подготовлено ' + ready + ' из ' + readyKeys.length : 'Открыть сцену';
      if (ready) {
        const badge = document.createElement('small');
        badge.textContent = ready + '/' + readyKeys.length;
        title.append(badge);
      }
      title.onclick = () => openScene(entry);
      edit.dataset.pixelIcon = 'pen';
      edit.setAttribute('aria-label', 'Изменить сцену ' + entry.title);
      edit.onclick = () => editScene(entry);
      row.append(title);
      if (entry.battleId && entry.battleId !== state.activeBattleId && state.combatants.some(actor => actor.role === 'player' || actor.role === 'ally')) {
        const party = document.createElement('button');
        party.type = 'button';
        party.className = 'scene-party';
        party.textContent = 'С отрядом';
        party.dataset.pixelIcon = 'people';
        party.title = 'Перенести героев из текущего боя и открыть сцену «' + entry.title + '»';
        party.onclick = () => openParty(entry);
        row.append(party);
      }
      row.append(edit);
      return row;
    }));
  }
  async function openScene(entry) {
    if (!entry || !(await dispatch('scene:open', { id: entry.id }))?.ok) return;
    sceneOpened(entry);
  }
  function sceneOpened(entry) {
    if (!entry) return;
    if (scenesDialog.open) closeDialog(scenesDialog);
    activeShow = { id: entry.id, campaign: getCampaigns().active, step: 0, queue: entry.showQueue };
    renderPresentationQueue();
    if (entry.noteId) showNote(entry.noteId);
  }
  let preparationPreview;
  async function warmSelectedMap() {
    const mapId = getState().scenes.find(entry => entry.id === preparationScene.value)?.mapId;
    if (!mapId || mapId === getState().activeMapId) return;
    const campaignId = getCampaigns().active;
    const key = campaignId + ':' + mapId;
    if (preparationPreview?.key === key) return;
    const current = preparationPreview = { key };
    try {
      const data = await previewMap({ mapId, expectedCampaignId: campaignId });
      if (preparationPreview !== current || getCampaigns().active !== campaignId || !data?.image) return;
      const image = new Image();
      image.decoding = 'async';
      image.src = assetURL(data.image, true);
      current.image = image;
    } catch { preparationPreview = null; }
  }
  function renderPreparationScenes() {
    const selected = preparationScene.value, entries = getState().scenes;
    preparationScene.replaceChildren(new Option(entries.length ? 'Выбери сцену' : 'Пока нет сцен', ''),
      ...entries.map(entry => new Option(entry.title, entry.id)));
    preparationScene.value = entries.some(entry => entry.id === selected) ? selected : '';
    preparationScene.disabled = !entries.length;
    preparationOpen.disabled = !preparationScene.value;
  }
  get('open-session-scenes').onclick = () => { renderScenes(); openDialog(scenesDialog.id); };
  get('preparation-manage-scenes').onclick = get('open-session-scenes').onclick;
  preparationScene.onchange = () => { preparationOpen.disabled = !preparationScene.value; warmSelectedMap(); };
  preparationOpen.onclick = () => openScene(getState().scenes.find(entry => entry.id === preparationScene.value));
  get('new-session-scene').onclick = () => editScene();
  form.onsubmit = async event => {
    event.preventDefault();
    const data = new FormData(form);
    const sound = preset.checked ? { loops: data.getAll('ambient'), ambientVolume: Number(data.get('ambientVolume')) / 100,
      musicVolume: Number(data.get('musicVolume')) / 100, loop: data.has('musicLoop') } : null;
    const { title, mapId, battleId, trackId, noteId } = Object.fromEntries(data);
    const ready = Object.fromEntries(readyKeys.map(key => [key, data.has('ready-' + key)]));
    if (!(await dispatch('scene:save', { title, mapId, battleId, trackId, noteId, sound, ready, showQueue: draftQueue, id: editingScene }))?.ok) return;
    if (editingScene && selectedShow()?.id === editingScene && JSON.stringify(activeShow.queue) !== JSON.stringify(draftQueue)) {
      get('restart-scene-show').click();
    }
    closeDialog(sceneEditor);
    renderScenes();
    openDialog(scenesDialog.id);
  };
  get('delete-session-scene').onclick = async () => {
    if (!await askConfirmation('Удалить сцену? Карта, бой и материалы останутся в кампании.') || !(await dispatch('scene:remove', { id: editingScene }))?.ok) return;
    closeDialog(sceneEditor);
    renderScenes();
    openDialog(scenesDialog.id);
  };
  return { openScene, sceneOpened, renderPresentationQueue, render() {
    if (campaignDialog.open) renderCampaigns();
    if (scenesDialog.open) renderScenes();
    if (!get('preparation-scenes').hidden) renderPreparationScenes();
    renderPresentationQueue();
  } };
}
