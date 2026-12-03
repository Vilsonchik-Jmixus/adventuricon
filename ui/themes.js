const ScreenThemes = Object.freeze({
  tavern: { name: 'Тёплая таверна', background: '#211610', accent: '#d5a872' },
  dark: { name: 'Чёрный сумрак', background: '#15171d', accent: '#c3b18b' },
  light: { name: 'Белая надежда', background: '#f7f3eb', accent: '#77531f' },
  red: { name: 'Бордовый бархат', background: '#251f24', accent: '#d7a2ac' },
  orange: { name: 'Терракотовая крыша', background: '#28221f', accent: '#d3a38a' },
  yellow: { name: 'Янтарный свет', background: '#27251f', accent: '#d0bd86' },
  green: { name: 'Лесной шалфей', background: '#202622', accent: '#a6bda0' },
  cyan: { name: 'Морская волна', background: '#1e2528', accent: '#93bcbe' },
  blue: { name: 'Синие сумерки', background: '#20222b', accent: '#9dacd2' },
  violet: { name: 'Сиреневый туман', background: '#25212d', accent: '#baa8d2' },
  moon: { name: 'Лунное серебро', background: '#1c2026', accent: '#a7bed0' },
  parchment: { name: 'Старый пергамент', background: '#f0e2c4', accent: '#80542d' },
  noir: { name: 'Мокрый асфальт', background: '#171f24', accent: '#a0b7bc', icon: 'cyan' },
  gothic: { name: 'Готический бархат', background: '#20181d', accent: '#d0a194', icon: 'red' },
  void: { name: 'Орбитальный док', background: '#171e25', accent: '#a5be9e', icon: 'green' },
  doomer: { name: 'Бетонные сумерки', background: '#202125', accent: '#bfb6a0', icon: 'dark' },
});

function themeIcon(id) {
  return id === 'tavern' ? 'assets/icon.png' : `assets/themes/${ScreenThemes[id]?.icon ?? id}.png`;
}

if (typeof module !== 'undefined') module.exports = { ScreenThemes, themeIcon };
