const Locations = (() => {
  const groups = [
    ['fantasy', 'Фэнтези', [
      ['cartographer-table', 'Стол картографа'],
      ['hearth-inn', 'Таверна у очага'],
      ['harbor-of-lanterns', 'Гавань фонарей'],
      ['apothecary', 'Лавка алхимика'],
      ['smithy', 'Кузница под навесом'],
      ['monastery-library', 'Монастырская библиотека'],
      ['market-square', 'Рынок у городских стен'],
      ['ruined-sanctuary', 'Храм под плющом'],
      ['stone-crypt', 'Каменная крипта'],
      ['mountain-village', 'Посёлок над ущельем'],
      ['study', 'Кабинет картографа', 'assets/welcome-cartographer.webp'],
      ['tavern', 'Таверна', 'assets/welcome-tavern.webp'],
    ]],
    ['nature', 'Сезоны и биомы', [
      ['spring-orchard', 'Весенний сад'],
      ['summer-lake', 'Летнее озеро'],
      ['autumn-road', 'Осенняя дорога'],
      ['snowy-pass', 'Заснеженный перевал'],
      ['desert-oasis', 'Оазис среди дюн'],
      ['rainforest-cascade', 'Водопад в джунглях'],
      ['salt-marsh', 'Туманное болото'],
      ['volcanic-ridge', 'Вулканический гребень'],
      ['bioluminescent-cave', 'Светящаяся пещера'],
      ['storm-coast', 'Берег перед штормом'],
    ]],
    ['modern', 'Наше время', [
      ['corner-cafe', 'Кафе под дождём'],
      ['city-metro', 'Станция метро'],
      ['rooftop', 'Крыша над городом'],
      ['public-library', 'Городская библиотека'],
      ['highway-motel', 'Мотель у трассы'],
      ['mountain-service', 'Заправка в горах'],
      ['observatory-dome', 'Обсерватория'],
      ['train-interior', 'Вагон ночного поезда'],
      ['after-school', 'Школа после уроков'],
      ['museum-hall', 'Зал музея'],
    ]],
    ['cyberpunk', 'Киберпанк', [
      ['neon-alley', 'Неоновый переулок'],
      ['night-market', 'Ночной мегарынок'],
      ['orbital-elevator-base', 'Башня корпорации'],
      ['cyber-clinic', 'Подпольная клиника'],
      ['netrunner-room', 'Убежище нетраннера'],
      ['elevated-train', 'Эстакада мегаполиса'],
      ['arcade', 'Игровой зал'],
      ['drone-yard', 'Двор дронов'],
      ['underpass', 'Тоннель под мегаполисом'],
      ['cloud-bar', 'Бар над облаками'],
    ]],
    ['scifi', 'Научная фантастика', [
      ['bridge', 'Мостик звездолёта'],
      ['orbital-greenhouse', 'Орбитальная оранжерея'],
      ['lunar-base', 'Лунная база'],
      ['mars-outpost', 'Посёлок на Марсе'],
      ['shuttle-bay', 'Ангар шаттлов'],
      ['cryo-lab', 'Криолаборатория'],
      ['alien-reef', 'Риф чужой планеты'],
      ['ringed-planet', 'Смотровая у Сатурна'],
      ['desert-wreck', 'Обломки в пустыне'],
      ['deep-space-relay', 'Станция дальней связи'],
    ]],
    ['noir', 'Нуар', [
      ['noir-office', 'Кабинет сыщика'],
      ['noir-station', 'Пустой вокзал'],
      ['noir-street', 'Мокрый бульвар'],
      ['noir-diner', 'Ночная закусочная'],
      ['noir-jazz', 'Джаз-клуб перед открытием'],
      ['noir-archive', 'Полицейский архив'],
      ['noir-pier', 'Пирс в тумане'],
      ['noir-hotel', 'Вестибюль отеля'],
      ['noir-roof', 'Крыша типографии'],
      ['noir-tram', 'Последний трамвай'],
    ]],
    ['eldritch', 'Мистический хоррор', [
      ['eldritch-quay', 'Порт китобоев'],
      ['eldritch-lighthouse', 'Маяк на чёрных скалах'],
      ['eldritch-university', 'Закрытая аудитория'],
      ['eldritch-cabin', 'Домик болотника'],
      ['eldritch-archives', 'Кабинет фольклориста'],
      ['eldritch-portal', 'Камни на пустоши'],
      ['eldritch-quarry', 'Заброшенная каменоломня'],
      ['eldritch-inn', 'Номера у перевала'],
      ['eldritch-radio', 'Радиостанция на мысе'],
      ['eldritch-tunnel', 'Чёрный ход катакомб'],
    ]],
    ['vampire', 'Вампирская готика', [
      ['gothic-ballroom', 'Зал закрытого бала'],
      ['gothic-club', 'Клуб под собором'],
      ['gothic-crypt', 'Склеп над городом'],
      ['gothic-greenhouse', 'Ночная оранжерея'],
      ['gothic-apartment', 'Квартира клана'],
      ['gothic-opera', 'Ложа заброшенной оперы'],
      ['gothic-boulevard', 'Аллея после полуночи'],
      ['gothic-sanctuary', 'Тайный совет'],
      ['gothic-vault', 'Подземное хранилище'],
      ['gothic-bridge', 'Мост над ночной рекой'],
    ]],
    ['grim-space', 'Мрачный космос', [
      ['grim-dock', 'Ремонтный док «Перигей»'],
      ['grim-shaft', 'Шахта на астероиде'],
      ['grim-reliquary', 'Орбитальный зал памяти'],
      ['grim-drifts', 'Ржавые верфи'],
      ['grim-cargo', 'Переход грузового корабля'],
      ['grim-spore', 'Изолированный отсек'],
      ['grim-port', 'Порт на мёртвой планете'],
      ['grim-reactor', 'Зал остывшего реактора'],
      ['grim-bridge', 'Капитанский мостик под тревогой'],
      ['grim-stair', 'Лестница городского улья'],
    ]],
    ['doomer', 'Постсоветские сумерки', [
      ['doomer-yard', 'Двор пятиэтажек'],
      ['doomer-stop', 'Конечная остановка'],
      ['doomer-entry', 'Подъезд под жёлтой лампой'],
      ['doomer-garage', 'Гаражный кооператив'],
      ['doomer-kitchen', 'Кухня на пятом этаже'],
      ['doomer-swings', 'Площадка под снегом'],
      ['doomer-house', 'Дом культуры'],
      ['doomer-market', 'Пустой рынок'],
      ['doomer-underpass', 'Переход у станции'],
      ['doomer-suburb', 'Окраина у железной дороги'],
    ]],
  ].map(([id, title, scenes]) => {
    const tags = {
      fantasy: 'фэнтези средневековье таверна', nature: 'природа биом сезон лес зима лето',
      scifi: 'фантастика космос будущее sci-fi', cyberpunk: 'киберпанк неон',
      modern: 'наше время город', noir: 'детектив криминал нуар',
      eldritch: 'хоррор лавкрафт ужас ктулху', vampire: 'готика ночь вампиры',
      'grim-space': 'фантастика sci-fi варп реактор индустриальный космос',
      doomer: 'постсоветский думер хрущёвка хрущевка дворы ссср',
    }[id] ?? '';
    return { id, title, scenes: scenes.map(([sceneId, name, welcome]) => ({
      id: sceneId, title: name, category: title, tags, image: welcome ?? `assets/locations/${sceneId}.webp`,
      thumbnail: welcome ?? `assets/locations/${sceneId}-thumb.webp`,
    })) };
  });
  const byId = new Map(groups.flatMap(group => group.scenes.map(scene => [scene.id, scene])));
  const paths = [...byId.values()].flatMap(scene => [scene.image, scene.thumbnail]);
  return { groups, get: id => byId.get(id), paths };
})();

function createLocationGallery({ getPresentation, present, openPreview, getWelcome, setWelcome }) {
  const category = document.getElementById('location-category');
  const list = document.getElementById('location-list');
  const artwork = document.getElementById('location-image');
  const title = document.getElementById('location-title');
  const show = document.getElementById('present-location');
  const welcome = document.getElementById('welcome-location');
  const search = document.getElementById('location-search'), filter = document.getElementById('location-favorites');
  const favorite = document.getElementById('favorite-location'), enlarge = document.getElementById('enlarge-location');
  const savedKey = 'dm-screen-location-favorites';
  function readFavorites() {
    try { return new Set((JSON.parse(localStorage.getItem(savedKey)) ?? []).filter(id => Locations.get(id))); }
    catch { return new Set(); }
  }
  let favorites = readFavorites(), favoritesOnly = false;
  let selected = Locations.groups[0].scenes[0], rendered = '';

  function tile(scene) {
    const button = document.createElement('button');
    const image = document.createElement('img');
    const label = document.createElement('span');
    button.type = 'button';
    button.className = 'gallery-tile';
    button.dataset.locationId = scene.id;
    button.title = scene.title + ' · ' + scene.category;
    image.src = scene.thumbnail;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    label.textContent = scene.title;
    button.append(image, label);
    return button;
  }

  function renderSelection() {
    enlarge.hidden = !selected;
    for (const button of [show, welcome, favorite]) button.disabled = !selected;
    if (!selected) { title.textContent = 'Локации не найдены'; return; }
    const active = getPresentation();
    const showing = active?.source === 'location' && active.id === selected.id;
    const onWelcome = getWelcome().id === selected.id;
    if (artwork.getAttribute('src') !== selected.image) artwork.src = selected.image;
    title.textContent = selected.title;
    show.textContent = showing ? 'На экране игроков' : 'Показать игрокам';
    show.disabled = showing;
    welcome.textContent = onWelcome ? 'Выбрана для заставки' : 'На заставку';
    welcome.disabled = onWelcome;
    favorite.setAttribute('aria-pressed', String(favorites.has(selected.id)));
    favorite.title = favorites.has(selected.id) ? 'Убрать из избранного' : 'Добавить в избранное';
    favorite.setAttribute('aria-label', favorite.title);
    for (const button of list.children) {
      button.setAttribute('aria-pressed', String(button.dataset.locationId === selected.id));
    }
  }

  function render() {
    if (!category.options.length) {
      category.replaceChildren(...Locations.groups.map(entry => new Option(`${entry.title} · ${entry.scenes.length}`, entry.id)), new Option('Все категории', 'all'));
    }
    const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const groups = category.value === 'all' || words.length ? Locations.groups : Locations.groups.filter(group => group.id === category.value);
    const rows = groups.flatMap(group => group.scenes).filter(scene => (!favoritesOnly || favorites.has(scene.id)) &&
      words.every(word => (scene.title + ' ' + scene.category + ' ' + scene.tags).toLowerCase().includes(word)));
    const signature = rows.map(row => row.id).join('|');
    if (rendered !== signature) {
      list.replaceChildren(...rows.map(tile));
      rendered = signature;
    }
    if (!rows.includes(selected)) selected = rows[0] ?? null;
    renderSelection();
  }

  category.onchange = () => { search.value = ''; render(); };
  search.oninput = render;
  filter.onclick = () => {
    favoritesOnly = !favoritesOnly;
    filter.setAttribute('aria-pressed', String(favoritesOnly));
    if (favoritesOnly) category.value = 'all';
    render();
  };
  favorite.onclick = () => {
    if (!selected) return;
    if (favorites.has(selected.id)) favorites.delete(selected.id);
    else favorites.add(selected.id);
    try { localStorage.setItem(savedKey, JSON.stringify([...favorites])); } catch {}
    render();
  };
  addEventListener('storage', event => { if (event.key === savedKey) { favorites = readFavorites(); if (category.options.length) render(); } });
  list.onclick = event => {
    const button = event.target.closest('[data-location-id]');
    if (!button) return;
    selected = Locations.get(button.dataset.locationId);
    renderSelection();
  };
  show.onclick = () => selected && present(selected.id);
  welcome.onclick = () => selected && setWelcome(selected.id);
  enlarge.onclick = () => selected && openPreview(selected.id);
  return { render };
}

if (typeof module !== 'undefined') module.exports = { Locations };
