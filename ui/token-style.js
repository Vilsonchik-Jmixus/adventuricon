const TokenStyle = (() => {
  const frames = [
    ['gold', 'Чеканное золото', '#ffd58a', '#825020', 'round', 'rivets'],
    ['ruby', 'Рубин', '#ff8483', '#89294e', 'octagon', 'gems'],
    ['emerald', 'Изумруд', '#92e9af', '#235a47', 'diamond', 'gems'],
    ['sapphire', 'Сапфир', '#87caff', '#304994', 'octagon', 'gems'],
    ['amethyst', 'Аметист', '#ddb5ff', '#563386', 'diamond', 'gems'],
    ['frost', 'Мороз', '#cdfbff', '#47798f', 'star', 'gems'],
    ['embers', 'Жар', '#ffbc63', '#ac3e2a', 'star', 'runes'],
    ['ivy', 'Плющ', '#cae481', '#415f36', 'round', 'runes'],
    ['bone', 'Кость', '#f0dfb3', '#73645e', 'shield', 'rivets'],
    ['iron', 'Железо', '#bdcbd7', '#48556b', 'square', 'rivets'],
    ['moon', 'Лунный камень', '#e1e4ff', '#4d537d', 'round', 'gems'],
    ['sun', 'Солнце', '#ffe370', '#ad692c', 'star', 'rivets'],
    ['coral', 'Коралл', '#ffb7ae', '#a04a63', 'shield', 'gems'],
    ['tide', 'Прибой', '#7cebd8', '#2f688a', 'round', 'runes'],
    ['obsidian', 'Обсидиан', '#c3a8e5', '#363047', 'octagon', 'rivets'],
    ['moss', 'Мох', '#adcf75', '#55613c', 'square', 'runes'],
    ['rose', 'Роза', '#ffafd9', '#853b73', 'star', 'gems'],
    ['copper', 'Медь', '#f5ad7c', '#7d4f43', 'shield', 'rivets'],
    ['runes', 'Древние руны', '#f8e9ae', '#756a43', 'diamond', 'runes'],
    ['storm', 'Грозовое небо', '#a5b8ff', '#42395b', 'square', 'gems'],
    ['bronze-laurel', 'Бронзовый лавр', '#e6bf79', '#526045', 'laurel', 'inlay'],
    ['witchfire', 'Ведьмин огонь', '#96eec2', '#295a5a', 'flame', 'sparks'],
    ['garnet-crown', 'Гранатовая корона', '#ffac87', '#8c2938', 'crown', 'inlay'],
    ['silver-wings', 'Серебряные крылья', '#e2eefc', '#647594', 'wings', 'stripes'],
    ['mechanism', 'Часовой механизм', '#efd678', '#79553c', 'gear', 'rivets'],
    ['deep-pearl', 'Жемчуг глубин', '#caf8f1', '#397c82', 'petals', 'pearls'],
    ['dragon-scale', 'Драконья чешуя', '#e7cd78', '#a74832', 'shield', 'stripes'],
    ['winter-crown', 'Зимняя корона', '#dbfaff', '#5171b9', 'crown', 'sparks'],
    ['lotus', 'Розовый лотос', '#ffb9d7', '#8f528f', 'petals', 'inlay'],
    ['night-watch', 'Ночной дозор', '#a6ade6', '#333456', 'shield', 'inlay'],
    ['phoenix', 'Феникс', '#ffca77', '#b84d58', 'wings', 'sparks'],
    ['amber-forge', 'Янтарная кузня', '#ffc581', '#8c4b36', 'flame', 'rivets'],
    ['forest-warden', 'Страж леса', '#bfd791', '#426244', 'laurel', 'pearls'],
    ['royal-banner', 'Королевский стяг', '#f4d695', '#71509b', 'crown', 'pearls'],
    ['ocean-compass', 'Морской компас', '#8ceaff', '#2b5191', 'gear', 'inlay'],
    ['black-sun', 'Чёрное солнце', '#f1bc83', '#442e42', 'gear', 'sparks'],
    ['jade-talisman', 'Нефритовый талисман', '#baf1b4', '#30755e', 'octagon', 'inlay'],
    ['twilight-moth', 'Сумеречный мотылёк', '#d4acf2', '#625484', 'wings', 'pearls'],
    ['desert-bloom', 'Цветок пустыни', '#ffd49a', '#ac6270', 'petals', 'stripes'],
    ['dusk-rose', 'Сумеречная роза', '#f2a3b6', '#6a385f', 'laurel', 'sparks'],
  ];
  // Each pair shares a silhouette and uses a different ornament.
  const pixelFrames = [
    ['siege-wall', 'Осадная стена', '#d2ba92', '#644533', 'battlements', 'masonry', '#ffdc8a'],
    ['winter-keep', 'Зимняя цитадель', '#b6f0ff', '#435686', 'battlements', 'beacons', '#f7fbff'],
    ['gothic-arch', 'Готический свод', '#daac78', '#4d3447', 'archway', 'etching', '#fcc6a7'],
    ['opal-chapel', 'Опаловая часовня', '#e3b5f2', '#516393', 'archway', 'shards', '#a8fff3'],
    ['anvil-badge', 'Клеймо наковальни', '#a6b0bd', '#2d3b52', 'hammerhead', 'bolts', '#c4f4f4'],
    ['foundry-flare', 'Искры литейной', '#ffad60', '#763742', 'hammerhead', 'beacons', '#ffec9e'],
    ['herald-halberds', 'Алебарды герольда', '#f6bc75', '#935241', 'halberds', 'rays', '#ffe4ae'],
    ['hollow-pikes', 'Пики пустоты', '#b5c5f8', '#393454', 'halberds', 'etching', '#f4b0ea'],
    ['royal-plate', 'Королевские латы', '#d3b5f8', '#584273', 'pauldron', 'masonry', '#ffda97'],
    ['red-plate', 'Алые наплечники', '#ef8b7b', '#542b46', 'pauldron', 'links', '#eacfa0'],
    ['quartz-prism', 'Кварцевая призма', '#ffc8ee', '#6a439c', 'prism', 'shards', '#b2ecff'],
    ['citrine-broken', 'Сколотый цитрин', '#f8d77e', '#905632', 'prism', 'bolts', '#ffac90'],
    ['scholars-gate', 'Врата книжников', '#d3b181', '#69445c', 'rune-gate', 'etching', '#f1ead3'],
    ['green-sanctum', 'Зелёный оберег', '#a3d8a8', '#36644d', 'rune-gate', 'weave', '#fff0a5'],
    ['comet-tail', 'Хвост кометы', '#ffd5ab', '#922f50', 'comet', 'rays', '#fff0bb'],
    ['blue-meteor', 'Синий метеорит', '#87caff', '#443d9a', 'comet', 'shards', '#e9c2ff'],
    ['brass-orbit', 'Латунная орбита', '#d6ac6c', '#50526a', 'orbital', 'links', '#f1ead5'],
    ['icy-satellite', 'Ледяной спутник', '#b6ccff', '#344478', 'orbital', 'beacons', '#84ffe3'],
    ['moon-bite', 'Укус луны', '#d2d3ef', '#373b65', 'crescent', 'shards', '#f7f2c8'],
    ['copper-eclipse', 'Медное затмение', '#ffb78f', '#6a364a', 'crescent', 'rays', '#ffe4a8'],
    ['bramble-wreath', 'Терновый венок', '#a8ca77', '#3c563e', 'bramble', 'weave', '#e3c28b'],
    ['scarlet-thorns', 'Алые шипы', '#ef9d88', '#642c45', 'bramble', 'shards', '#ffc6d1'],
    ['elk-antlers', 'Оленьи рога', '#d9b891', '#674832', 'antlers', 'etching', '#f5e1b5'],
    ['spirit-antlers', 'Рога духа', '#a0e2c7', '#315969', 'antlers', 'beacons', '#ecffee'],
    ['maple-fire', 'Огненный клён', '#ff956e', '#834336', 'maple', 'rays', '#ffe384'],
    ['maple-dusk', 'Кленовый сумрак', '#bc83ad', '#55395c', 'maple', 'weave', '#f0b4a1'],
    ['pond-lily', 'Прудовая лилия', '#efacda', '#665582', 'lily', 'petal-pins', '#dcf8cf'],
    ['morning-lily', 'Утренняя лилия', '#f6e5ac', '#8b5573', 'lily', 'shards', '#ffe4e9'],
    ['old-oak', 'Старый дуб', '#b9c68a', '#5c4733', 'oak', 'masonry', '#f2ce91'],
    ['rowan-grove', 'Рябиновая роща', '#e4a77d', '#63365b', 'oak', 'petal-pins', '#ffeea4'],
    ['sunset-reef', 'Риф на закате', '#ff9c8b', '#813e67', 'reef', 'petal-pins', '#fff2a1'],
    ['jade-reef', 'Нефритовый риф', '#74d5bc', '#245674', 'reef', 'weave', '#f3e8b3'],
    ['pearl-nautilus', 'Жемчужный наутилус', '#ffe1bc', '#7d5d8a', 'nautilus', 'links', '#f6f6ec'],
    ['abyss-shell', 'Раковина бездны', '#8cb0e9', '#303653', 'nautilus', 'etching', '#c5e1fc'],
    ['foaming-wave', 'Пенный гребень', '#9ff3f1', '#3372a1', 'sea-wave', 'shards', '#effcff'],
    ['night-surge', 'Ночной вал', '#7bb8d1', '#29375f', 'sea-wave', 'beacons', '#acffe4'],
    ['north-star', 'Полярная звезда', '#c6e4ff', '#4c4e98', 'star-fall', 'beacons', '#fff8d8'],
    ['golden-nova', 'Золотая сверхновая', '#ffc46f', '#853a48', 'star-fall', 'rays', '#fff3a1'],
    ['dusty-visor', 'Пыльный визор', '#d5a77f', '#4c4654', 'visor', 'bolts', '#fae9ad'],
    ['indigo-visor', 'Индиговый визор', '#b79bf8', '#353f78', 'visor', 'circuits', '#a2f5ff'],
    ['cyber-antenna', 'Кибернетическая антенна', '#76cdb5', '#245b74', 'antenna', 'circuits', '#ddffe8'],
    ['radio-array', 'Радиомаяк', '#ffa273', '#653958', 'antenna', 'bolts', '#ffe8aa'],
    ['guardian-armor', 'Броня хранителя', '#a7c8e3', '#3b465b', 'mecha', 'etching', '#f8d6a5'],
    ['neon-seraph', 'Неоновый серафим', '#f0a0d4', '#58336f', 'mecha', 'circuits', '#a8f3fe'],
    ['violet-pulse', 'Лиловый импульс', '#c2a0f4', '#503b8a', 'pulse', 'links', '#fbadc8'],
    ['storm-signal', 'Сигнал бури', '#9ce7ed', '#3d557c', 'pulse', 'circuits', '#eef69e'],
    ['crypt-jaw', 'Челюсть крипты', '#e7d4a9', '#5d4b68', 'crypt', 'masonry', '#f7edc7'],
    ['necro-relic', 'Реликвия некроманта', '#b2a1df', '#453958', 'crypt', 'shards', '#97dfbc'],
    ['cinder-drake', 'Пепельный дракон', '#ffa383', '#833d4b', 'drake', 'rays', '#ffe6ad'],
    ['glacier-drake', 'Ледниковый дракон', '#99daff', '#334b81', 'drake', 'petal-pins', '#e1faf7'],
  ];
  const recolors = [
    ['siege-wall-russet', 'Ржавая осадная стена', 'siege-wall', '#ed9980', '#77433b', '#ffd4a2'],
    ['winter-keep-peridot', 'Хризолитовая цитадель', 'winter-keep', '#c0d97a', '#556439', '#f2ffd1'],
    ['gothic-arch-rose', 'Розовый готический свод', 'gothic-arch', '#e59ac6', '#6c3658', '#f9d1e8'],
    ['opal-chapel-aqua', 'Аквамариновая часовня', 'opal-chapel', '#77dec8', '#376b79', '#f3ffc2'],
    ['anvil-badge-bronze', 'Бронзовое клеймо', 'anvil-badge', '#e4ac73', '#664235', '#f3dfb2'],
    ['foundry-flare-stardust', 'Искры звёздной кузни', 'foundry-flare', '#a9b6ff', '#543b7e', '#ffe0fc'],
    ['herald-halberds-jade', 'Нефритовые алебарды', 'herald-halberds', '#9bd7a7', '#3b6149', '#e9fbb4'],
    ['hollow-pikes-ember', 'Пики углей', 'hollow-pikes', '#f39b87', '#73334c', '#ffe6bd'],
    ['royal-plate-blue', 'Синие королевские латы', 'royal-plate', '#92c3eb', '#3b5a85', '#ecdc9d'],
    ['red-plate-black', 'Воронёные наплечники', 'red-plate', '#9eafbf', '#333743', '#e9b9a2'],
    ['quartz-prism-green', 'Мятный кварц', 'quartz-prism', '#8ee2bb', '#34634f', '#ffe8a6'],
    ['citrine-broken-blue', 'Сколотый топаз', 'citrine-broken', '#93d3f0', '#645595', '#fbc2e5'],
    ['scholars-gate-dusk', 'Сумеречные врата', 'scholars-gate', '#c59ee7', '#453b71', '#f0d7ba'],
    ['green-sanctum-berry', 'Ягодный оберег', 'green-sanctum', '#df91a9', '#6c3858', '#ffdda3'],
    ['comet-tail-mint', 'Мятный хвост кометы', 'comet-tail', '#8adfcf', '#34588d', '#eafff5'],
    ['blue-meteor-blood', 'Багровый метеорит', 'blue-meteor', '#ff918b', '#6c375c', '#ffd4be'],
    ['brass-orbit-moon', 'Серебряная орбита', 'brass-orbit', '#b6c8ec', '#434a77', '#e4f4ff'],
    ['icy-satellite-sun', 'Солнечный спутник', 'icy-satellite', '#f5cc7e', '#6d5064', '#fff2c2'],
    ['moon-bite-violet', 'Лиловый укус луны', 'moon-bite', '#cba7ed', '#543b75', '#ffe8c8'],
    ['copper-eclipse-blue', 'Ледяное затмение', 'copper-eclipse', '#a1defa', '#38547c', '#e3f7ff'],
    ['bramble-wreath-frost', 'Иней на терновнике', 'bramble-wreath', '#b5dce2', '#4e616d', '#eff8d7'],
    ['scarlet-thorns-silver', 'Серебряные шипы', 'scarlet-thorns', '#bcd4dd', '#4f526b', '#f3f5fc'],
    ['elk-antlers-green', 'Рога в лишайнике', 'elk-antlers', '#bccd8a', '#46533a', '#ead8a9'],
    ['spirit-antlers-purple', 'Рога лунного духа', 'spirit-antlers', '#cfaff0', '#563a79', '#f8dfee'],
    ['maple-fire-yellow', 'Золотой клён', 'maple-fire', '#f6cf73', '#856034', '#fcf2ae'],
    ['pond-lily-turquoise', 'Бирюзовая лилия', 'pond-lily', '#80d8cf', '#42617f', '#ffdbea'],
    ['sunset-reef-purple', 'Сиреневый риф', 'sunset-reef', '#c2a3ee', '#5b3e80', '#ffe2bb'],
    ['abyss-shell-red', 'Раковина цвета крови', 'abyss-shell', '#dd8995', '#713444', '#f7d1bb'],
    ['neon-seraph-blue', 'Лазурный серафим', 'neon-seraph', '#8eb8fc', '#3c4d83', '#cffbe9'],
    ['cinder-drake-lilac', 'Сиреневый дракон', 'cinder-drake', '#c7a6eb', '#593469', '#f9d9c8'],
  ];
  const originals = new Map(pixelFrames.map(entry => [entry[0], entry]));
  frames.push(...pixelFrames, ...recolors.map(([id, name, original, light, shade, accent]) => {
    const [, , , , shape, decoration] = originals.get(original);
    return [id, name, light, shade, shape, decoration, accent];
  }));
  const catalogue = new Map(frames.map(frame => [frame[0], frame]));
  const size = value => [.5, 1, 2, 3].includes(Number(value)) ? Number(value) : 1;
  const frame = value => catalogue.get(value) ?? frames[0];
  const manualFrame = actor => actor.frameManual ?? Boolean(actor.tokenFrame && actor.tokenFrame !== frames[0][0]);
  const frameFor = (actor, token) => frame(manualFrame(actor) ? actor.tokenFrame : token?.tokenFrame ?? actor.tokenFrame)[0];
  const feet = (value, fallback, min, max) => Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  const elevation = value => feet(value, 0, -9999, 9999);
  const vision = value => feet(value, 30, 5, 120);
  // The player view uses screen pixels, independent of the map's resolution.
  const playerNameMin = value => Number.isFinite(value) ? Math.min(40, Math.max(9, Math.round(value))) : 20;
  const playerOutline = value => ['white', 'custom', 'rainbow', 'off'].includes(value) ? value : 'white';
  const outlineColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '#ffca69';
  return { frames, size, frame, manualFrame, frameFor, elevation, vision, playerNameMin, playerOutline, outlineColor };
})();

if (typeof module !== 'undefined') module.exports = TokenStyle;
