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
  ].map(([id, title, scenes]) => ({
    id, title,
    scenes: scenes.map(([id, title, welcome]) => ({
      id, title, image: welcome ?? `assets/locations/${id}.webp`,
      thumbnail: welcome ?? `assets/locations/${id}-thumb.webp`,
    })),
  }));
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
  let group = Locations.groups[0], selected = group.scenes[0], renderedGroup;

  function tile(scene) {
    const button = document.createElement('button');
    const image = document.createElement('img');
    const label = document.createElement('span');
    button.type = 'button';
    button.className = 'gallery-tile';
    button.dataset.locationId = scene.id;
    button.title = scene.title;
    image.src = scene.thumbnail;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    label.textContent = scene.title;
    button.append(image, label);
    return button;
  }

  function renderSelection() {
    const active = getPresentation();
    const showing = active?.source === 'location' && active.id === selected.id;
    const onWelcome = getWelcome().id === selected.id;
    if (artwork.getAttribute('src') !== selected.image) artwork.src = selected.image;
    title.textContent = selected.title;
    show.textContent = showing ? 'На экране игроков' : 'Показать игрокам';
    show.disabled = showing;
    welcome.textContent = onWelcome ? 'Выбрана для заставки' : 'На заставку';
    welcome.disabled = onWelcome;
    for (const button of list.children) {
      button.setAttribute('aria-pressed', String(button.dataset.locationId === selected.id));
    }
  }

  function render() {
    if (!category.options.length) {
      category.replaceChildren(...Locations.groups.map(entry => new Option(`${entry.title} · ${entry.scenes.length}`, entry.id)));
    }
    if (renderedGroup !== group) {
      category.value = group.id;
      list.replaceChildren(...group.scenes.map(tile));
      renderedGroup = group;
    }
    renderSelection();
  }

  category.onchange = () => {
    const chosen = Locations.groups.find(entry => entry.id === category.value);
    if (!chosen || group === chosen) return;
    group = chosen;
    selected = group.scenes[0];
    render();
  };
  list.onclick = event => {
    const button = event.target.closest('[data-location-id]');
    if (!button) return;
    selected = Locations.get(button.dataset.locationId);
    renderSelection();
  };
  show.onclick = () => present(selected.id);
  welcome.onclick = () => setWelcome(selected.id);
  document.getElementById('enlarge-location').onclick = () => openPreview(selected.id);
  return { render };
}

if (typeof module !== 'undefined') module.exports = { Locations };
