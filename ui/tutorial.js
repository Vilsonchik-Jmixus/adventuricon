function createTutorial({ openDialog, closeDialog, refreshRemote, useWorkspace, setTablesOpen }) {
  const get = id => document.getElementById(id);
  const library = get('tutorial-dialog'), guide = get('tutorial-guide');
  const card = get('tutorial-card'), outline = get('tutorial-outline'), arrow = get('tutorial-arrow');
  const next = get('tutorial-next'), back = get('tutorial-back'), chapterSelect = get('tutorial-chapter');
  const chapters = [...tutorialWorkspaceChapters, ...tutorialSettingsChapters];
  const course = chapters.flatMap((chapter, part) => chapter.steps.map((step, index) => ({ ...step, part, index })));
  const chapterStart = chapters.map((_, part) => course.findIndex(step => step.part === part));
  let active, closing, frame = 0;
  let pointerInGuide = false;
  const tabs = [
    '#show-sheets, #show-gallery, #show-notes',
    '#music-tracks-tab, #sound-pad-tab',
    '#gallery-show-images, #gallery-show-locations',
    '[data-story-tool]',
    '[data-terrain-tool]',
  ];

  // The catalogue opens app-owned controls and restores preview UI when a step is left.
  const chapterButtons = chapters.map(({ id, title, icon }, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.lesson = id;
    button.dataset.pixelIcon = icon || 'book';
    button.textContent = title;
    chapterSelect.add(new Option(title, String(index)));
    return button;
  });
  get('tutorial-lessons').replaceChildren(...chapterButtons);

  const asArray = value => Array.isArray(value) ? value : value ? [value] : [];
  const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
  const modal = () => document.activeElement?.closest('dialog:modal') || [...document.querySelectorAll('dialog:modal')].at(-1);
  function find(selectors) {
    const dialog = modal();
    for (const selector of asArray(selectors)) {
      for (const element of document.querySelectorAll(selector)) {
        if ((!dialog || dialog.contains(element)) && !guide.contains(element) && visible(element)) return element;
      }
    }
  }

  function scrollTarget(element) {
    for (let parent = element?.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const vertical = /^(auto|scroll)$/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight;
      const horizontal = /^(auto|scroll)$/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth;
      if (vertical || horizontal) {
        const rect = element.getBoundingClientRect(), box = parent.getBoundingClientRect();
        const top = box.top + parent.clientTop, left = box.left + parent.clientLeft;
        const dy = vertical && rect.height <= parent.clientHeight
          ? Math.min(0, rect.top - top - 8) || Math.max(0, rect.bottom - top - parent.clientHeight + 8) : 0;
        const dx = horizontal && rect.width <= parent.clientWidth
          ? Math.min(0, rect.left - left - 8) || Math.max(0, rect.right - left - parent.clientWidth + 8) : 0;
        if (dx || dy) {
          if (!active.scrolls.has(parent)) active.scrolls.set(parent, [parent.scrollLeft, parent.scrollTop]);
          parent.scrollBy({ left: dx, top: dy, behavior: 'instant' });
        }
      }
      if (parent.matches(':popover-open, :modal')) break;
    }
  }

  function bounds(element) {
    if (!element) return;
    const rect = element.getBoundingClientRect();
    let left = Math.max(5, rect.left), right = Math.min(innerWidth - 5, rect.right);
    let top = Math.max(5, rect.top), bottom = Math.min(innerHeight - 5, rect.bottom);
    if (!element.matches(':popover-open, :modal')) {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const box = parent.getBoundingClientRect();
        if (style.overflowX !== 'visible') {
          left = Math.max(left, box.left);
          right = Math.min(right, box.right);
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top, box.top);
          bottom = Math.min(bottom, box.bottom);
        }
        if (parent.matches(':popover-open, :modal')) break;
      }
    }
    if (right - left > 1 && bottom - top > 1) return { left, right, top, bottom };
  }

  function showGuide() {
    const parent = modal() || document.body;
    if (guide.parentElement !== parent) {
      if (guide.matches(':popover-open')) guide.hidePopover();
      parent.append(guide);
    }
    if (!guide.matches(':popover-open')) guide.showPopover();
  }
  const clamp = (value, min, max) => Math.min(Math.max(min, max), Math.max(min, value));
  function position() {
    if (!active || active.busy || pointerInGuide) return;
    showGuide();
    const step = course[active.index];
    const rect = bounds(find(step.target)) || bounds(find(step.fallback));
    get('tutorial-context').toggleAttribute('hidden', !!rect);
    outline.toggleAttribute('hidden', !rect);
    arrow.toggleAttribute('hidden', !rect);
    const { offsetWidth: width, offsetHeight: height } = card;
    const margin = 12, gap = 25;
    if (!rect) {
      card.style.left = Math.max(margin, innerWidth - width - margin) + 'px';
      card.style.top = Math.max(margin, innerHeight - height - margin) + 'px';
      refreshRemote();
      return;
    }

    const { left, top, right, bottom } = rect, centerX = (left + right) / 2, centerY = (top + bottom) / 2;
    const centerCardX = clamp(centerX - width / 2, margin, innerWidth - width - margin);
    const centerCardY = clamp(centerY - height / 2, margin, innerHeight - height - margin);
    const directions = [
      { x: centerCardX, y: bottom + gap, side: 'up', room: innerHeight - bottom - gap - height },
      { x: centerCardX, y: top - height - gap, side: 'down', room: top - gap - height },
      { x: right + gap, y: centerCardY, side: 'left', room: innerWidth - right - gap - width },
      { x: left - width - gap, y: centerCardY, side: 'right', room: left - gap - width },
    ];
    const dialog = modal()?.getBoundingClientRect();
    if (dialog) {
      directions.unshift(
        { x: dialog.right + gap, y: centerCardY, side: 'left', room: innerWidth - dialog.right - gap - width },
        { x: dialog.left - width - gap, y: centerCardY, side: 'right', room: dialog.left - gap - width },
      );
    }
    const placement = directions.find(option => option.room >= margin) ||
      directions.reduce((best, option) => option.room > best.room ? option : best);
    const x = clamp(placement.x, margin, innerWidth - width - margin);
    const y = clamp(placement.y, margin, innerHeight - height - margin);
    const above = placement.side === 'up', below = placement.side === 'down';
    const arrowX = above || below ? clamp(centerX, x + 17, x + width - 17)
      : placement.side === 'left' ? x - 8 : x + width + 8;
    const arrowY = above ? y - 8 : below ? y + height + 8 : clamp(centerY, y + 17, y + height - 17);
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    Object.assign(outline.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
    Object.assign(arrow.style, { left: arrowX + 'px', top: arrowY + 'px' });
    arrow.dataset.direction = placement.side;
    refreshRemote();
  }

  function schedule() {
    if (!active || active.busy || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }
  const changes = new MutationObserver(records => {
    if (records.some(record => !guide.contains(record.target))) schedule();
  });
  function observe() {
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-expanded', 'aria-pressed'] });
  }
  const paint = () => new Promise(resolve => requestAnimationFrame(resolve));
  const openDialogs = () => [...document.querySelectorAll('dialog:modal')];
  const openPopovers = () => [...document.querySelectorAll('[popover]:popover-open')].filter(element => element !== guide);
  function clickControl(control, contextClick = false) {
    const root = document.documentElement;
    root.setAttribute('data-tutorial-opening', '');
    try {
      if (contextClick) control.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      else control.click();
    } finally { root.removeAttribute('data-tutorial-opening'); }
  }

  async function apply(action) {
    if (action.when && !find(action.when)) return () => {};
    if (action.check) {
      const input = find(action.check);
      if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox' || !input.closest('dialog:modal')) return;
      const previous = input.checked;
      if (previous !== action.value) clickControl(input);
      return () => { if (input.isConnected && input.checked !== previous) clickControl(input); };
    }
    if (action.select) {
      const input = find(action.select);
      if (!(input instanceof HTMLSelectElement) || !input.closest('dialog:modal')) return;
      const previous = input.value;
      if (previous === action.value || !Array.from(input.options).some(option => option.value === action.value)) return () => {};
      const change = value => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      };
      change(action.value);
      return () => { if (input.isConnected && input.value === action.value) change(previous); };
    }
    const opener = find(action.click ?? action.contextClick);
    if (!opener || opener.matches(':disabled') || !(opener instanceof HTMLButtonElement || opener.matches('summary')) ||
      (opener.form && opener.type === 'submit')) return;
    const disclosure = opener.matches('summary') ? opener.parentElement : null;
    const tabGroup = tabs.find(group => opener.matches(group));
    const previousTab = tabGroup && [...document.querySelectorAll(tabGroup)].find(button => button.getAttribute('aria-pressed') === 'true');
    if (disclosure?.open || opener.getAttribute('aria-expanded') === 'true' ||
      (tabGroup && opener.getAttribute('aria-pressed') === 'true')) return () => {};
    const previousDialogs = openDialogs(), previousPopovers = openPopovers();
    const previousExpansion = document.querySelector('.panel.expanded');
    const expandedAttribute = opener.getAttribute('aria-expanded');
    const beforePressed = opener.getAttribute('aria-pressed');
    clickControl(opener, Boolean(action.contextClick));
    await paint();
    const usedDialogs = openDialogs().filter(dialog => !previousDialogs.includes(dialog));
    const usedPopovers = openPopovers().filter(popup => !previousPopovers.includes(popup));
    const expansion = document.querySelector('.panel.expanded');
    const expandedNow = expansion && expansion !== previousExpansion ? expansion : null;
    const moving = [...usedDialogs, expandedNow].filter(Boolean).flatMap(element => element.getAnimations())
      .filter(animation => animation.playState === 'running' && animation.effect.getTiming().iterations !== Infinity);
    if (moving.length) await Promise.allSettled(moving.map(animation => animation.finished));
    return () => {
      if (disclosure) disclosure.open = false;
      const closer = action.close && find(action.close);
      if (closer && closer !== opener && !closer.matches(':disabled')) clickControl(closer);
      if (previousTab && previousTab !== opener && visible(previousTab) && opener.getAttribute('aria-pressed') === 'true') clickControl(previousTab);
      if (expandedAttribute === 'false' && opener.getAttribute('aria-expanded') === 'true' &&
          (!opener.popoverTargetElement || opener.popoverTargetElement.matches(':popover-open'))) clickControl(opener);
      for (const popup of usedPopovers) {
        if (popup.matches(':popover-open')) popup.hidePopover();
      }
      for (const dialog of usedDialogs.reverse()) {
        if (dialog.open) closeDialog(dialog);
      }
      const collapse = expandedNow?.classList.contains('expanded') && expandedNow.querySelector('[data-expand]');
      if (collapse) clickControl(collapse);
      if (action.click === '#open-random-tables' && beforePressed === 'false') setTablesOpen?.(false);
      for (const previous of previousDialogs) {
        if (!previous.open) openDialog(previous.id);
      }
    };
  }
  function rollback(session, count = 0) {
    while (session.effects.length > count) session.effects.pop().undo?.();
  }
  function stepsFor(step) {
    return asArray(step.open).map(action => typeof action === 'string' ? { click: action } : action);
  }
  async function enterStep(session, step, actions) {
    let count = 0;
    while (count < actions.length && count < session.effects.length &&
      JSON.stringify(actions[count]) === JSON.stringify(session.effects[count].action)) count++;
    rollback(session, count);
    async function applyActions(from) {
      for (let i = from; i < actions.length; i++) {
        const action = actions[i], undo = await apply(action);
        if (!undo) return false;
        session.effects.push({ action, undo });
        if (active !== session) return false;
      }
      return true;
    }
    const opened = await applyActions(count);
    if (active === session && count && (!opened || !find(step.target))) {
      rollback(session);
      await applyActions(0);
    }
  }

  function render(session) {
    const step = course[session.index], chapter = chapters[step.part];
    const progress = get('tutorial-progress');
    progress.textContent = (step.index + 1) + ' / ' + chapter.steps.length;
    progress.title = (session.index + 1) + ' из ' + course.length + ' по всему курсу';
    chapterSelect.value = String(step.part);
    get('tutorial-step-title').textContent = step.title;
    get('tutorial-step-text').textContent = step.text;
    back.disabled = session.index === 0;
    next.disabled = false;
    next.textContent = session.index === course.length - 1 ? 'Готово' : 'Далее';
    showGuide();
    scrollTarget(find(step.target) || find(step.fallback));
    position();
    next.focus({ preventScroll: true });
  }
  async function go(index) {
    const session = active;
    if (!session || session.busy || index < 0 || index >= course.length) return;
    session.index = index;
    session.busy = true;
    if (guide.matches(':popover-open')) guide.hidePopover();
    try {
      const step = course[index], actions = stepsFor(step);
      session.pending = enterStep(session, step, actions);
      await session.pending;
      await paint();
    } finally {
      if (active === session) {
        session.pending = null;
        session.busy = false;
        render(session);
      }
    }
  }
  function stop() {
    const session = active;
    if (!session) return false;
    active = null;
    changes.disconnect();
    pointerInGuide = false;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (guide.matches(':popover-open')) guide.hidePopover();
    document.body.append(guide);
    const restore = async () => {
      rollback(session);
      await session.restoreWorkspace?.();
      for (const [element, [left, top]] of session.scrolls) {
        if (element.isConnected) element.scrollTo({ left, top, behavior: 'instant' });
      }
      document.body.removeAttribute('data-tutorial-active');
      get('screen-settings').focus({ preventScroll: true });
      refreshRemote();
    };
    closing = Promise.resolve(session.pending).then(restore, restore).finally(() => { closing = null; });
    return true;
  }
  async function start(index) {
    if (closing) await closing;
    document.body.setAttribute('data-tutorial-active', '');
    closeDialog(library);
    const session = { index, effects: [], scrolls: new Map(), busy: true };
    active = session;
    observe();
    session.pending = Promise.resolve(useWorkspace()).then(restore => { session.restoreWorkspace = restore; });
    await session.pending;
    if (active !== session) return;
    session.busy = false;
    await go(index);
  }

  next.onclick = () => active && (active.index + 1 === course.length ? stop() : go(active.index + 1));
  back.onclick = () => active && go(active.index - 1);
  chapterSelect.onchange = () => go(chapterStart[Number(chapterSelect.value)]);
  get('tutorial-exit').onclick = stop;
  get('tutorial-start').onclick = () => start(0);
  for (const id of ['welcome-tutorial', 'open-tutorial']) get(id).onclick = async event => {
    const dialog = event.currentTarget.closest('dialog');
    stop();
    if (closing) await closing;
    if (dialog.open) closeDialog(dialog);
    if (!library.open) openDialog(library.id);
  };
  get('tutorial-lessons').onclick = event => {
    const id = event.target.closest('[data-lesson]')?.dataset.lesson;
    if (id) start(chapterStart[chapters.findIndex(chapter => chapter.id === id)]);
  };
  card.addEventListener('pointerdown', () => { pointerInGuide = true; });
  addEventListener('pointerup', () => { pointerInGuide = false; schedule(); });
  addEventListener('pointercancel', () => { pointerInGuide = false; schedule(); });
  addEventListener('blur', () => { pointerInGuide = false; });
  addEventListener('resize', schedule);
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('animationend', schedule, true);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !stop()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener('cancel', event => { if (stop()) event.preventDefault(); }, true);
  return { stop };
}
