function createTokenSelection({ viewport, button, box, canStart, select }) {
  let enabled = false, finish;
  button.onclick = () => {
    if (enabled) close();
    else {
      enabled = true;
      button.setAttribute('aria-pressed', 'true');
      viewport.classList.add('selecting-map-tokens');
      viewport.focus({ preventScroll: true });
    }
  };
  function close() {
    const active = enabled || Boolean(finish);
    finish?.();
    enabled = false;
    button.setAttribute('aria-pressed', 'false');
    viewport.classList.remove('selecting-map-tokens');
    return active;
  }
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || finish || !canStart() || event.target.closest('button:not(.token)') ||
        (!event.altKey && (!enabled || event.target.closest('[data-token]')))) return;
    event.preventDefault();
    event.stopPropagation();
    viewport.focus({ preventScroll: true });
    const pointer = event.pointerId;
    const { clientX: x, clientY: y } = event;
    const bounds = viewport.getBoundingClientRect();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const rectangle = event => {
      const endX = Math.max(bounds.left, Math.min(bounds.right, event.clientX));
      const endY = Math.max(bounds.top, Math.min(bounds.bottom, event.clientY));
      return { left: Math.min(x, endX), top: Math.min(y, endY), right: Math.max(x, endX), bottom: Math.max(y, endY) };
    };
    const move = event => {
      if (event.pointerId !== pointer) return;
      const { left, top, right, bottom } = rectangle(event);
      box.hidden = false;
      Object.assign(box.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
    };
    finish = event => {
      listeners.abort();
      finish = null;
      box.hidden = true;
      if (viewport.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
      if (!event) return;
      const { left, top, right, bottom } = rectangle(event);
      const ids = right - left < 4 && bottom - top < 4 ? [] : [...viewport.querySelectorAll('.token[data-token]')].flatMap(token => {
        const face = token.getBoundingClientRect();
        return face.right >= left && face.bottom >= top && face.left <= right && face.top <= bottom ? [token.dataset.token] : [];
      });
      select(ids);
    };
    viewport.setPointerCapture(pointer);
    viewport.addEventListener('pointermove', move, options);
    viewport.addEventListener('pointerup', event => { if (event.pointerId === pointer) finish(event); }, options);
    viewport.addEventListener('pointercancel', () => finish?.(), options);
    viewport.addEventListener('lostpointercapture', () => finish?.(), options);
  }, true);
  return { close };
}
