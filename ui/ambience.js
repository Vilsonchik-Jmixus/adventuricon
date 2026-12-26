const ambience = (() => {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const storageKey = 'dm-screen-appearance';
  function readAppearance() {
    try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; }
  }
  function welcomeIllustration() {
    return Locations.get(readAppearance()?.illustration) ?? Locations.get('study');
  }
  function setWelcomeIllustration(id) {
    if (!Locations.get(id)) return false;
    try { localStorage.setItem(storageKey, JSON.stringify({ ...readAppearance(), illustration: id })); }
    catch { return false; }
    dispatchEvent(new Event('welcome-illustration-changed'));
    return true;
  }
  function applyAppearance(preferences) {
    const root = document.documentElement;
    root.toggleAttribute('data-reduced-motion', preferences?.motion === true);
    root.toggleAttribute('data-high-contrast', preferences?.contrast === true);
    root.dataset.density = ['compact', 'spacious'].includes(preferences?.density) ? preferences.density : 'normal';
    root.dataset.textSize = ['large', 'largest'].includes(preferences?.textSize) ? preferences.textSize : 'normal';
  }
  const motionReduced = () => reducedMotion.matches || document.documentElement.hasAttribute('data-reduced-motion');
  applyAppearance(readAppearance());
  addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    applyAppearance(readAppearance());
    dispatchEvent(new Event('welcome-illustration-changed'));
  });
  const tips = [
    'Shift + щелчок подсвечивает точку на карте игрокам.',
    'Правый щелчок по жетону открывает состояния бойца.',
    '★ добавляет открытую страницу справочника в закладки.',
    'Сохрани связь карты с боем через «⋯» в списке боёв.',
    'Нажми на портрет бойца, чтобы показать его игрокам.',
    'В карточке бойца введи «−7» для урона или «+5» для лечения.',
    'Ctrl + колёсико меняет масштаб карты мастера.',
    'Метка на карте открывает нужную карточку на сюжетной доске.',
    'F во время перетаскивания жетона ставит точку маршрута, Alt + F убирает её.',
    '«Перед игрой» в кампаниях найдёт пропавшие файлы и ссылки.',
    '«С отрядом» переносит раны и эффекты героев в следующий бой.',
    'Звёздочка в книге добавляет страницу в закладки.',
    'Ctrl + Shift + Z повторяет отменённое действие на карте.',
  ];
  let previousCombat;

  function animate(element, frames, duration) {
    // A geometry read immediately after replacing a card forces the browser
    // to lay out the entire tracker synchronously on every change of HP.
    if (!element?.isConnected || motionReduced() || element.closest('[hidden]')) return;
    element.animate(frames, { duration, easing: 'cubic-bezier(.2,.65,.3,1)' });
  }

  function combat(list, roster, battle, turn, round) {
    const previous = previousCombat;
    previousCombat = { roster, battle, turn, round };
    if (previous?.roster === roster && previous.turn === turn && previous.round === round) return;
    if (!previous || previous.battle !== battle || motionReduced() || list.closest('[hidden]')) return;
    if (round !== previous.round) {
      animate(document.getElementById('round'), [{ color: 'var(--mint)' }, {}], 260);
    }
    for (const card of list.querySelectorAll('.combat-card')) {
      const id = card.dataset.id;
      if (turn === id && turn !== previous.turn) {
        animate(card, [{ boxShadow: 'inset 5px 0 var(--mint)' }, {}], 230);
      }
      const before = previous.roster.get(id), after = roster.get(id);
      if (!before || (before.hp === after.hp && before.maxHp === after.maxHp)) continue;
      animate(card.querySelector('.hp-readout'), [
        { backgroundColor: after.hp < before.hp ? '#874630' : '#4e6440', color: '#fff1d8' }, {},
      ], 260);
    }
  }

  function fadeImage(image) {
    image.addEventListener('load', () => {
      animate(image, [{ opacity: .22 }, { opacity: 1 }], 280);
    });
  }

  function start({ openDialog, closeDialog, showAtStart, showTip }) {
    const get = id => document.getElementById(id);
    const settings = get('screen-settings-dialog');
    const welcome = get('welcome-dialog');
    const soundButton = get('welcome-sound');
    const jingle = get('welcome-jingle');
    const illustration = get('welcome-illustration');
    const tip = get('screen-tip'), tipText = get('tip-text');
    const compactTips = matchMedia('(max-width: 1120px)');
    const options = settings.querySelectorAll('[data-screen-option]');
    const saved = readAppearance();
    const preferences = { welcome: saved?.welcome !== false, sound: saved?.sound !== false,
      tips: saved?.tips !== false, motion: saved?.motion === true, contrast: saved?.contrast === true,
      density: saved?.density ?? 'normal', textSize: saved?.textSize ?? 'normal' };
    const density = get('interface-density'), textSize = get('interface-text');
    density.onchange = () => setPreference('density', density.value);
    textSize.onchange = () => setPreference('textSize', textSize.value);
    illustration.replaceChildren(...Locations.groups.map(group => {
      const optionGroup = document.createElement('optgroup');
      optionGroup.label = group.title;
      optionGroup.append(...group.scenes.map(scene => new Option(scene.title, scene.id)));
      return optionGroup;
    }));
    let tipIndex = 0, tipTimer, fadeTimer;

    function stopSound() {
      clearInterval(fadeTimer);
      if (jingle.paused) return;
      fadeTimer = setInterval(() => {
        jingle.volume = Math.max(0, jingle.volume - .1);
        if (jingle.volume === 0 || jingle.paused) {
          clearInterval(fadeTimer);
          jingle.pause();
        }
      }, 18);
    }

    function playSound() {
      clearInterval(fadeTimer);
      if (!jingle.getAttribute('src')) jingle.src = 'assets/welcome-jingle.wav';
      jingle.currentTime = 0;
      jingle.volume = .46;
      jingle.play().catch(() => {});
    }

    function scheduleTip() {
      clearTimeout(tipTimer);
      if (!preferences.tips || document.hidden || motionReduced()) return;
      tipTimer = setTimeout(() => {
        if (!tip.matches(':hover, :focus') && !document.querySelector('dialog[open]')) nextTip();
        scheduleTip();
      }, 15000);
    }

    function nextTip() {
      tipIndex = (tipIndex + 1) % tips.length;
      renderTip();
      animate(tipText, [{ opacity: .1, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], 290);
    }

    function renderTip() {
      tipText.textContent = tips[tipIndex];
      tip.title = `${tips[tipIndex]} Нажми для следующего совета.`;
    }

    function renderPreferences() {
      applyAppearance(preferences);
      density.value = document.documentElement.dataset.density;
      textSize.value = document.documentElement.dataset.textSize;
      options.forEach(input => { input.checked = preferences[input.dataset.screenOption]; });
      soundButton.setAttribute('aria-pressed', String(preferences.sound));
      get('welcome-sound-label').textContent = preferences.sound ? 'Звук вкл.' : 'Звук выкл.';
      tip.hidden = !preferences.tips;
      scheduleTip();
    }

    function setPreference(key, value) {
      preferences[key] = value;
      try { localStorage.setItem(storageKey, JSON.stringify({ ...readAppearance(), ...preferences })); } catch {}
      if (key === 'sound' && !value) stopSound();
      renderPreferences();
    }

    function showWelcome(playJingle = true) {
      get('welcome-art-image').src = welcomeIllustration().image;
      openDialog(welcome.id);
      if (playJingle && preferences.sound) playSound();
    }

    get('screen-settings').hidden = false;
    get('screen-settings').onclick = () => openDialog(settings.id);
    get('preview-welcome').onclick = event => { closeDialog(settings); showWelcome(event.isTrusted); };
    options.forEach(input => {
      input.onchange = () => setPreference(input.dataset.screenOption, input.checked);
    });
    const renderIllustration = () => { illustration.value = welcomeIllustration().id; };
    addEventListener('welcome-illustration-changed', renderIllustration);
    illustration.onchange = () => {
      if (!setWelcomeIllustration(illustration.value)) {
        renderIllustration();
        showTip('Не удалось сохранить заставку.');
      }
    };
    soundButton.onclick = () => {
      setPreference('sound', !preferences.sound);
      if (preferences.sound) playSound();
    };
    welcome.addEventListener('close', stopSound);
    tip.onclick = () => { nextTip(); if (compactTips.matches) showTip(tips[tipIndex]); scheduleTip(); };
    document.addEventListener('visibilitychange', scheduleTip);
    reducedMotion.addEventListener('change', scheduleTip);
    renderTip();
    renderPreferences();
    renderIllustration();
    if (showAtStart && preferences.welcome) showWelcome();
    return () => { if (preferences.welcome) showWelcome(); };
  }

  return { combat, fadeImage, start, motionReduced, welcomeIllustration, setWelcomeIllustration };
})();
