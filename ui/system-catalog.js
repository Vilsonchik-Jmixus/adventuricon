const SystemCatalog = (() => {
  const numeric = (id, name, value = 0, max = 100, min = 0) => ({ id, name, type: 'number', value, max, min });
  const written = (id, name) => ({ id, name, type: 'text' });
  const clock = (id, name, value, max, reset = false) => ({ id, name, type: 'clock', value, max, reset });
  const check = (id, name, reset = false) => ({ id, name, type: 'check', value: reset, reset });
  const group = (title, url, icon, links = []) => ({ title, url, icon, links: links.map(([title, url, icon]) => ({ title, url, icon })) });
  const dnd2014 = 'https://www.dndbeyond.com/sources/dnd/basic-rules-2014';
  const dnd2024 = 'https://www.dndbeyond.com/sources/dnd/br-2024';
  const cthulhu = 'https://callofcthulhuwiki.chaosium.com/';
  const fate = 'https://fate-srd.com/fate-core';
  const pathfinder = 'https://paizo.com/blog/modes-of-play-encounter';
  const vampire = 'https://renegadegamestudios.com/pdf-vampire-the-masquerade/';
  const darkness = 'https://www.paradoxinteractive.com/games/world-of-darkness';
  const wrath = 'https://cubicle7games.com/en_GB/blog/what-is-wrath-glory';
  const abilities = ['Сила', 'Ловкость', 'Телосложение', 'Интеллект', 'Мудрость', 'Харизма'];
  const dndFields = [
    numeric('armor', 'Класс доспеха', 10), numeric('level', 'Уровень', 1, 20), numeric('proficiency', 'Бонус мастерства', 2, 20),
    ...abilities.map((name, i) => numeric('ability-' + i, name, 10, 30))
  ];
  const entries = [
    { id: 'dnd-2014', name: 'D&D 5e', label: 'D&D 5e · 2014', icon: 'dice', engine: 'd20',
      unit: 'фут.', cell: 5, speed: 30, health: 'ХП', dnd: true, source: dnd2014,
      fieldList: [...dndFields, check('inspiration', 'Вдохновение')] },
    { id: 'dnd-2024', name: 'D&D 5e · 2024', icon: 'dice', engine: 'd20', unit: 'фут.', cell: 5, speed: 30, health: 'ХП',
      dnd: true, source: dnd2024, fieldList: [...dndFields, check('inspiration', 'Героическое вдохновение')],
      reference: group('D&D 2024', dnd2024, 'dice', [['Броски и ход игры', dnd2024 + '/playing-the-game', 'dice']]) },
    { id: 'vampire-v5', name: 'Vampire: The Masquerade V5', icon: 'hunger', engine: 'hunger', unit: 'м', cell: 1,
      health: 'Здоровье', resource: 'Воля', speed: 6, initiative: 'manual', source: vampire,
      fieldList: [clock('hunger', 'Голод', 1, 5), numeric('humanity', 'Человечность', 7, 10), numeric('generation', 'Поколение', 13, 20),
        written('clan', 'Клан'), numeric('potency', 'Сила крови', 0, 10), written('touchstones', 'Опоры')],
      conditions: ['Ошеломлён', 'Безумие', 'Торпор'] },
    { id: 'world-of-darkness', name: 'World of Darkness', icon: 'moon', engine: 'pool-d10', unit: 'м', cell: 1,
      health: 'Здоровье', resource: 'Воля', speed: 6, initiative: 'manual', source: darkness,
      fieldList: [numeric('resolve', 'Решимость', 2, 10), numeric('composure', 'Самообладание', 2, 10),
        numeric('integrity', 'Целостность', 7, 10), written('drive', 'Мотив')],
      conditions: ['Ранен', 'Испуган', 'Без сознания'] },
    { id: 'wrath-and-glory', name: 'Warhammer 40,000 · Wrath & Glory', icon: 'reactor', engine: 'wrath', unit: 'м', cell: 1,
      health: 'Раны', resource: 'Шок', speed: 6, initiative: 'sides', source: wrath,
      fieldList: [numeric('tier', 'Ранг', 1, 10), numeric('wrath', 'Ярость', 2, 20), numeric('glory', 'Слава', 0, 20),
        numeric('defence', 'Защита', 2, 50), numeric('resolve', 'Стойкость', 2, 50), numeric('corruption', 'Порча')],
      conditions: ['Повален', 'Пригвождён', 'Истощён'] },
    { id: 'cthulhu-7', name: 'Call of Cthulhu 7e', icon: 'eye', engine: 'percentile', unit: 'м', cell: 1,
      health: 'Здоровье', resource: 'Рассудок', speed: 7, initiative: 'stat', initiativeField: 'dex', source: cthulhu,
      fieldList: [numeric('dex', 'Ловкость', 50), numeric('luck', 'Удача', 50, 99), numeric('mythos', 'Мифы Ктулху', 0, 99),
        numeric('mp', 'Очки магии', 10), written('occupation', 'Профессия')],
      conditions: ['Тяжёлая рана', 'Без сознания', 'Временное безумие'],
      reference: group('Call of Cthulhu', cthulhu, 'eye', [['Рассудок', cthulhu + 'rules/sanity.html', 'mind'],
        ['С чего начать', 'https://www.chaosium.com/call-of-cthulhu-getting-started/', 'book']]) },
    { id: 'pathfinder-2', name: 'Pathfinder 2e', icon: 'actions', engine: 'degrees', unit: 'фут.', cell: 5,
      health: 'ХП', resource: 'Фокус', speed: 25, source: pathfinder,
      fieldList: [clock('actions', 'Действия', 3, 3, true), check('reaction', 'Реакция', true), numeric('perception', 'Восприятие', 0, 60, -10),
        numeric('armor', 'Класс доспеха', 10), numeric('level', 'Уровень', 1, 25)],
      conditions: ['Испуган', 'Замедлен', 'Ослаблен', 'Сбит с ног', 'При смерти'],
      reference: group('Pathfinder 2e', 'https://paizo.com/pathfinder/', 'actions', [['Режим боя', pathfinder, 'swords'], ['FAQ', 'https://paizo.com/pathfinder/faq/', 'book']]) },
    { id: 'fate-core', name: 'Fate Core', icon: 'fate', engine: 'fate', unit: 'зон.', cell: 1,
      health: 'Стресс', resource: 'Очки судьбы', speed: 1, initiative: 'manual', source: fate + '/character-sheet',
      fieldList: [written('concept', 'Высокая концепция'), written('trouble', 'Проблема'), written('aspects', 'Аспекты'),
        clock('physical', 'Физический стресс', 0, 4), clock('mental', 'Ментальный стресс', 0, 4), written('consequences', 'Последствия')],
      conditions: ['Лёгкое последствие', 'Среднее последствие', 'Тяжёлое последствие'],
      reference: group('Fate Core SRD', fate, 'fate', [['Броски и шкала', fate + '/taking-action-dice-ladder', 'dice'],
        ['Стресс и последствия', fate + '/stress-consequences', 'mind']]) },
  ];
  const engines = {
    d20: 'd20 и модификатор', degrees: 'd20 и степени успеха', percentile: 'Процентная проверка',
    hunger: 'Пул d10 с Голодом', 'pool-d10': 'Пул d10 с порогом', wrath: 'Пул d6 с кубиком Ярости',
    fate: '4 кубика Fate', formula: 'Формула из меню бросков',
  };
  const initiatives = { d20: 'd20 + бонус', manual: 'Вручную', stat: 'По полю листа', sides: 'Чередование сторон', none: 'Сцена без очереди' };
  const icons = {
    book: 'Книга', dice: 'Кубик', hunger: 'Капля', moon: 'Луна', reactor: 'Реактор', eye: 'Глаз',
    actions: 'Действия', fate: 'Судьба', mind: 'Рассудок', web: 'Глобус', star: 'Звезда', people: 'Персонажи',
    swords: 'Мечи', shield: 'Щит', spark: 'Искра', bag: 'Сумка', heart: 'Сердце', hex: 'Соты',
    scene: 'Сцена', terrain: 'Местность', table: 'Таблица', clock: 'Часы', folder: 'Папка', pin: 'Метка',
  };
  return { entries, engines, initiatives, icons };
})();
if (typeof module !== 'undefined') module.exports = SystemCatalog;
