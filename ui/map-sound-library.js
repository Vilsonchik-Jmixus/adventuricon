// These files are only requested when a sound is played.
(() => {
  const sounds = [];
  const group = (category, loop, entries) => {
    for (const [id, name] of Object.entries(entries)) {
      sounds.push({ id, name, category, loop, src: 'assets/map-sounds/' + id + '.mp3' });
    }
  };
  group('Природа', true, {
    fire: 'Треск костра', rain: 'Ливень по крыше', surf: 'Морской прибой',
    river: 'Горный ручей', forest: 'Птицы в лесу', night: 'Ночные сверчки',
    wind: 'Ветер в ущелье', cave: 'Капли в пещере'
  });
  group('Места', true, {
    smith: 'У наковальни', clock: 'Часовая башня', shrine: 'Древнее святилище',
    portal: 'Магический портал', engine: 'Гул реактора', station: 'Орбитальная станция'
  });
  group('События', false, {
    knock: 'Стук в дверь', bells: 'Храмовый колокол', thunder: 'Раскат грома',
    unlock: 'Щелчок замка', secret: 'Тайный проход', step: 'Шаги на лестнице'
  });
  group('Реплики', false, {
    guard: 'Стой! Кто идёт?', whisper: 'Слышишь? Мы здесь не одни.',
    host: 'Добро пожаловать, путники!', alarm: 'Внимание! Покиньте отсек!'
  });
  if (typeof module !== 'undefined') module.exports = sounds;
  else window.MapSoundLibrary = sounds;
})();
