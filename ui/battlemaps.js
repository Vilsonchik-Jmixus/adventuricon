// Shared by the renderer and the main process. Only allow-listed assets can be imported.
const Battlemaps = (() => {
  const groups = [
    ['woods', 'Леса и поляны', [
      'Переправа у водопада', 'Круг друидов', 'Разбойничий лагерь', 'Затопленная роща', 'Холм старых камней',
      'Обвал на тракте', 'Осенняя застава', 'Тропа среди грибов', 'Забытый алтарь', 'У озера светлячков',
    ]],
    ['snow', 'Север', [
      'Перевал ледяных игл', 'Замёрзшее озеро', 'Дозор у разлома', 'Горячие источники', 'Тундра в сумерках',
      'Зимний форт', 'Три переправы', 'Храм вечной зимы', 'Приют на склоне', 'Кристальный ледник',
    ]],
    ['sand', 'Пески и каньоны', [
      'Две пальмы у оазиса', 'Караванная стоянка', 'Колодец на закате', 'Каменоломня', 'Руины солнечного храма',
      'Высохшая река', 'Каньон коршунов', 'Сад песочных часов', 'Аллея обелисков', 'Арена затерянного города',
    ]],
    ['sea', 'Море и острова', [
      'Пиратский бриг', 'Порт на сваях', 'Сундук контрабандиста', 'Цепь островов', 'Маяк на скалах',
      'Абордаж', 'Солёная лагуна', 'Форт на отмели', 'Разбитая пристань', 'Храм приливов',
    ]],
    ['depths', 'Пещеры', [
      'Грибной грот', 'Соляная шахта', 'Лавовые мосты', 'Подземное озеро', 'Дыхание вулкана',
      'Затопленные копи', 'Расколотый алтарь', 'Друза аметистов', 'Логово дракона', 'Штольни под крепостью',
    ]],
    ['town', 'Города и деревни', [
      'Базар у фонтана', 'Площадь у канала', 'Сгоревший квартал', 'Двор ремесленников', 'Посёлок у брода',
      'Сады знати', 'Городские ворота', 'Рыбный рынок', 'Переулок фонарщиков', 'Заброшенное кладбище',
    ]],
    ['crypt', 'Подземелья', [
      'Крипта королей', 'Темница с камерами', 'Святилище забвения', 'Сточные каналы', 'Зал испытаний',
      'Усыпальница близнецов', 'Зал у огненной реки', 'Гробница жреца', 'Хранилище реликвий', 'Печать бездны',
    ]],
    ['keep', 'Таверны и замки', [
      'Таверна у моста', 'Тронный зал', 'Парадная библиотека', 'Большой пир', 'Покои герцога',
      'Обитель чародея', 'Крепостной двор', 'Винный погреб', 'Гостиница на тракте', 'Зал часовни',
    ]],
    ['city', 'Наше время', [
      'Ночной перекрёсток', 'Станция метро', 'Стоянка под мостом', 'Заброшенный склад', 'Больничный корпус',
      'Платформа депо', 'Погрузочный терминал', 'Двор многоэтажек', 'Офисный этаж', 'Ангар у трассы',
    ]],
    ['space', 'Космос и киберпанк', [
      'Реактор орбитальной станции', 'Шлюз грузового корабля', 'Неоновая магистраль', 'Лаборатория клонов', 'Мостик флагмана',
      'Стыковочный узел', 'Красная планета', 'Серверная корпорации', 'Отсек криосна', 'Портал в пустоту',
    ]],
  ];
  const all = groups.flatMap(([category, group, titles]) => titles.map((title, i) => {
    const id = category + '-' + (i + 1);
    const walls = ['town', 'keep', 'crypt', 'city', 'space'].includes(category) &&
      !['town-6', 'city-1', 'city-3', 'space-3'].includes(id);
    return { id, category, group, title, walls, grid: 64, cols: 32, rows: 22,
      image: 'assets/battlemaps/' + id + '.webp', thumbnail: 'assets/battlemaps/thumbs/' + id + '.webp' };
  }));
  const catalog = new Map(all.map(map => [map.id, map]));
  return { groups, all, get: id => catalog.get(id) };
})();

if (typeof module !== 'undefined') module.exports = Battlemaps;

function initBattlemaps() {
  if (detachedPanel) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'battlemap-library';
  dialog.setAttribute('aria-labelledby', 'bm-heading');
  dialog.innerHTML = `
    <div class="dialog-heading"><h2 data-pixel-icon="map" id="bm-heading">Готовые карты</h2>
      <button type="button" class="icon-button" aria-label="Закрыть" data-pixel-icon="close" data-close-dialog></button></div>
    <div class="bm-toolbar">
      <select id="bm-category" aria-label="Категория"><option value="">Все категории</option></select>
      <input type="search" id="bm-search" autofocus placeholder="Найти карту" aria-label="Найти карту">
      <span id="bm-count" role="status"></span>
    </div>
    <div class="bm-content">
      <div id="bm-tiles" aria-label="Библиотека карт"></div>
      <section id="bm-detail">
        <div id="bm-preview"><img alt="" decoding="async"></div>
        <div class="bm-caption"><strong id="bm-title"></strong><span>32 × 22 клетки</span></div>
        <div class="bm-options">
          <label class="checkbox-label"><input type="checkbox" id="bm-fog"> Туман войны</label>
          <label class="checkbox-label" hidden><input type="checkbox" id="bm-walls" checked> Стены построек</label>
        </div>
        <p id="bm-message" role="status">Откроется новая карта. Текущая останется в списке.</p>
        <button type="button" class="primary-button" id="bm-create" data-pixel-icon="add">Создать карту</button>
      </section>
    </div>`;
  document.body.append(dialog);
  const category = $('bm-category'), search = $('bm-search'), tiles = $('bm-tiles');
  const create = $('bm-create'), preview = $('bm-preview').querySelector('img');
  const message = $('bm-message'), hint = message.textContent;
  let selected, busy = false, context;
  for (const [id, title] of Battlemaps.groups) category.add(new Option(title, id));
  const normalize = text => text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
  function select(entry) {
    selected = entry;
    message.textContent = hint;
    create.disabled = !selected || busy;
    $('bm-walls').parentElement.hidden = !selected?.walls;
    $('bm-title').textContent = selected?.title ?? 'Нет совпадений';
    for (const tile of tiles.children) tile.setAttribute('aria-pressed', String(tile.dataset.battlemap === selected?.id));
    if (selected) preview.src = selected.image;
    else preview.removeAttribute('src');
  }
  function render() {
    const words = normalize(search.value).split(/\s+/);
    const filtered = Battlemaps.all.filter(map => (!category.value || category.value === map.category) &&
      words.every(word => normalize(map.group + ' ' + map.title).includes(word)));
    $('bm-count').textContent = filtered.length + ' из ' + Battlemaps.all.length;
    tiles.replaceChildren(...filtered.map(map => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.dataset.battlemap = map.id;
      const thumb = new Image();
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.decoding = 'async';
      thumb.src = map.thumbnail;
      tile.append(thumb, map.title);
      return tile;
    }));
    if (!filtered.length) tiles.textContent = 'Попробуй другое название или категорию.';
    select(filtered.includes(selected) ? selected : filtered[0]);
    tiles.scrollTop = 0;
  }
  tiles.onclick = event => {
    const tile = event.target.closest('[data-battlemap]');
    if (tile && !busy) select(Battlemaps.get(tile.dataset.battlemap));
  };
  search.oninput = render;
  category.onchange = () => { search.value = ''; render(); };
  $('open-battlemaps').onclick = () => {
    if (busy || dialog.open) return;
    context = currentContext();
    if (!selected) { category.value = ''; search.value = ''; }
    render();
    openDialog(dialog.id);
    tiles.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  create.onclick = async () => {
    if (!selected || busy) return;
    const id = selected.id;
    busy = search.disabled = category.disabled = create.disabled = true;
    try {
      const answer = await dispatch('map:battlemap', { id, fogEnabled: $('bm-fog').checked, walls: $('bm-walls').checked }, context);
      if (answer?.ok) {
        if (dialog.open) closeDialog(dialog);
        if (campaignId === context.expectedCampaignId) $('fit-map').click();
      }
      else message.textContent = answer?.error || 'Не удалось создать карту';
    } catch {
      message.textContent = 'Не удалось создать карту. Повтори попытку.';
    } finally {
      busy = search.disabled = category.disabled = create.disabled = false;
    }
  };
  dialog.addEventListener('close', () => {
    preview.removeAttribute('src');
    tiles.replaceChildren();
    syncRemoteBounds();
  });
}
