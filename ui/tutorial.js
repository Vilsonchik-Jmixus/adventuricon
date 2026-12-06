function createTutorial({ openDialog, closeDialog, refreshRemote, showNotes, useWorkspace }) {
  const get = id => document.getElementById(id);
  const dialog = get('tutorial-dialog'), guide = get('tutorial-guide');
  const card = get('tutorial-card'), outline = get('tutorial-outline'), arrow = get('tutorial-arrow');
  const next = get('tutorial-next'), back = get('tutorial-back');
  const lessons = {
    start: [
      ['#add-combatant', 'Добавь участника', 'В трекере можно задать имя, здоровье и портрет. Кнопка «На карту» предложит выбрать клетку.'],
      ['#map-viewport', 'Действия жетона', 'Выбери жетон и нажми пробел. В панели можно изменить здоровье, состояния, высоту и видимость.'],
      ['[data-detach="map"]', 'Открой окно игроков', 'Перенеси окно на второй монитор. В ширме по-прежнему можно двигать жетоны и управлять сценой.'],
    ],
    map: [
      ['#select-token-group', 'Выдели группу', 'Включи «Выделить» и протяни рамку по карте. Можно сразу начать рамку с Alt. Потяни за любой выбранный жетон, чтобы переместить группу.'],
      ['#map-settings', 'Настрой сетку и подписи', 'Выбери форму и цвет сетки, включи её у игроков и задай размер имён персонажей.'],
      ['#player-settings', 'Покажи карту по QR', 'В настройках экрана игроков нажми «Начать показ». Игроки могут открыть ссылку или QR-код в той же сети.'],
    ],
    notes: [
      ['#story-add', 'Создай заметку', 'Запиши реплику или описание. Цвет и значок помогают найти нужную карточку на доске.'],
      ['#story-viewport', 'Свяжи сюжет', 'Потяни круглую ручку одной карточки к другой. Ctrl + колёсико меняет масштаб доски.'],
      ['[data-map-group="scene"]', 'Поставь метку', 'Открой «Сцена», выбери «Метка заметки» и укажи место на карте. Нажатие на метку откроет карточку.'],
    ],
  };
  let steps, index, returnTo, frame;
  const limit = (value, min, max) => Math.min(Math.max(min, max), Math.max(min, value));
  function position() {
    if (!steps) return;
    const target = document.querySelector(steps[index][0]);
    const rect = target?.getBoundingClientRect();
    const visible = rect?.width && rect.height && getComputedStyle(target).visibility === 'visible' &&
      rect.left < innerWidth && rect.right > 0 && rect.top < innerHeight && rect.bottom > 0;
    outline.hidden = arrow.hidden = !visible;
    const width = card.offsetWidth, height = card.offsetHeight;
    if (!visible) {
      card.style.left = (innerWidth - width - 18) + 'px';
      card.style.top = (innerHeight - height - 18) + 'px';
      refreshRemote();
      return;
    }
    const left = Math.max(6, rect.left), right = Math.min(innerWidth - 6, rect.right);
    const top = Math.max(6, rect.top), bottom = Math.min(innerHeight - 6, rect.bottom);
    const center = (left + right) / 2;
    const below = bottom + height + 32 < innerHeight || top < height + 32;
    const x = limit(center - width / 2, 12, innerWidth - width - 12);
    const y = limit(below ? bottom + 30 : top - height - 30, 12, innerHeight - height - 12);
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    const align = limit(center, x + 17, x + width - 17);
    Object.assign(outline.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
    Object.assign(arrow.style, { left: align + 'px', top: (below ? y - 16 : y + height - 3) + 'px' });
    arrow.dataset.below = String(below);
    refreshRemote();
  }
  function schedule() {
    if (!steps || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }
  function render() {
    const [, title, description] = steps[index];
    get('tutorial-progress').textContent = (index + 1) + ' / ' + steps.length;
    get('tutorial-step-title').textContent = title;
    get('tutorial-step-text').textContent = description;
    back.disabled = index === 0;
    next.textContent = index === steps.length - 1 ? 'Готово' : 'Далее';
    position();
  }
  function stop() {
    if (!steps) return false;
    steps = null;
    guide.hidePopover();
    returnTo?.focus({ preventScroll: true });
    refreshRemote();
    return true;
  }
  next.onclick = () => { if (index + 1 === steps.length) stop(); else { index++; render(); } };
  back.onclick = () => { index--; render(); };
  get('tutorial-exit').onclick = stop;
  for (const id of ['welcome-tutorial', 'open-tutorial']) get(id).onclick = event => {
    stop();
    closeDialog(event.target.closest('dialog'));
    returnTo = get('screen-settings');
    openDialog(dialog.id);
  };
  dialog.onclick = async event => {
    const choice = event.target.closest('[data-lesson]')?.dataset.lesson;
    if (!choice) return;
    closeDialog(dialog);
    await useWorkspace();
    if (choice === 'notes') showNotes();
    steps = lessons[choice];
    index = 0;
    guide.showPopover();
    render();
    next.focus({ preventScroll: true });
  };
  addEventListener('resize', schedule);
  document.addEventListener('scroll', schedule, true);
  return { stop };
}
