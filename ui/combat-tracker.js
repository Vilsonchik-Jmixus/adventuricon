function createCombatTracker({ onOpenActorMenu, onDensityChange, refreshRemote }) {
  const panel = document.querySelector('.panel.combat');
  const list = document.getElementById('combat-list');
  const density = document.getElementById('combat-density');
  const viewButton = document.getElementById('open-combat-view');
  const sizes = ['compact', 'normal', 'large'];
  let active, frame = 0, lastWheel = -Infinity, shownCount;

  function fit() {
    if (density.value !== 'fit' || !list.clientHeight) return;
    list.dataset.rosterDensity = 'normal';
    if (list.scrollHeight > list.clientHeight + 1) list.dataset.rosterDensity = 'compact';
  }

  function setDensity(value) {
    if (![...sizes, 'fit'].includes(value)) value = 'normal';
    if (density.value !== value) density.value = value;
    if (value === 'fit') fit();
    else list.dataset.rosterDensity = value;
    const name = density.selectedOptions[0].textContent;
    viewButton.title = `Плотность списка · ${name}. Колесо меняет размер.`;
  }

  function chooseDensity(value) {
    setDensity(value);
    onDensityChange(value);
  }
  density.onchange = () => chooseDensity(density.value);

  function wheel(event) {
    if ((!event.ctrlKey && event.currentTarget !== viewButton) || !event.deltaY) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel < 135) return;
    lastWheel = event.timeStamp;
    const current = sizes.indexOf(list.dataset.rosterDensity ?? 'normal');
    const next = sizes[Math.max(0, Math.min(sizes.length - 1, current - Math.sign(event.deltaY)))];
    if (next !== density.value) chooseDensity(next);
  }
  list.addEventListener('wheel', wheel, { passive: false });
  viewButton.addEventListener('wheel', wheel, { passive: false });
  new ResizeObserver(fit).observe(list);

  function close(restoreFocus = false) {
    if (!active) return false;
    const { anchor, menu } = active;
    active = null;
    menu.hidePopover();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
    refreshRemote();
    return true;
  }

  function position() {
    if (!active) return;
    const { anchor, menu, actor } = active;
    const bounds = anchor.getBoundingClientRect();
    const clip = (actor ? list : panel).getBoundingClientRect();
    if (getComputedStyle(anchor).visibility !== 'visible' || !bounds.width || bounds.bottom <= clip.top || bounds.top >= clip.bottom) {
      close();
      return;
    }
    const { width, height } = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.right - width, innerWidth - width - 8));
    const below = bounds.bottom + height + 6 <= innerHeight - 8;
    const top = below ? bounds.bottom + 5 : Math.max(8, bounds.top - height - 5);
    Object.assign(menu.style, { left: left + 'px', top: top + 'px' });
    refreshRemote();
  }

  function schedulePosition() {
    if (!active || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }

  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-close-combat-menu') && active?.menu.contains(button)) {
      close(true);
      return;
    }
    if (!button.dataset.combatPopover) return;
    const same = active?.anchor === button;
    close();
    if (same) return;
    const menu = document.getElementById(button.dataset.combatPopover);
    const actor = button.dataset.hpAction ?? button.dataset.combatMore;
    if (actor && !onOpenActorMenu(menu.id, actor, true)) return;
    active = { menu, anchor: button, actor };
    button.setAttribute('aria-expanded', 'true');
    menu.showPopover({ source: button });
    position();
    if (active) (menu.querySelector('[autofocus], select') ?? menu.querySelector('button:not([disabled], [hidden])'))?.focus({ preventScroll: true });
  });

  document.addEventListener('pointerdown', event => {
    if (!active || event.target.closest('#tutorial-guide')) return;
    if (!active.menu.contains(event.target) && !active.anchor.contains(event.target)) close();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !active || document.querySelector('#tutorial-guide:popover-open')) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }, true);
  document.addEventListener('scroll', schedulePosition, true);
  addEventListener('resize', schedulePosition);

  function refresh(count) {
    if (shownCount !== count) { shownCount = count; fit(); }
    if (!active?.actor) return;
    const { anchor, actor, menu } = active;
    if (!anchor.isConnected) {
      const replacement = list.querySelector(`[data-id="${CSS.escape(actor)}"] [data-combat-popover="${menu.id}"]`);
      if (!replacement) { close(); return; }
      active.anchor = replacement;
      replacement.setAttribute('aria-expanded', 'true');
    }
    if (!onOpenActorMenu(menu.id, actor)) { close(); return; }
    schedulePosition();
  }

  return { close, refresh, setDensity };
}
