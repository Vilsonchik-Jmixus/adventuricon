// Loaded in the main window only. The two visible leaves share one manuscript.
function initAdventureBook() {
  if (detachedPanel) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'adventure-book-dialog';
  dialog.setAttribute('aria-label', 'Книга приключения');
  const emblem = `<svg viewBox="0 0 60 56" width="60" height="56" aria-hidden="true" shape-rendering="crispEdges">
    <path fill="#70412b" d="M4 26h4v-8h4v-4h4v-4h8V6h12v4h8v4h4v4h4v8h4v8h-4v8h-4v4h-4v4h-8v4H24v-4h-8v-4h-4v-4H8v-8H4z"/>
    <path fill="#ecb158" d="M6 24h4v-8h4v-4h4V8h8V4h8v4h8v4h4v4h4v8h4v8h-4v8h-4v4h-4v4h-8v4h-8v-4h-8v-4h-4v-4h-4v-8H6z"/>
    <path fill="#532922" d="M10 24h4v-8h4v-4h8V8h8v4h8v4h4v8h4v8h-4v8h-4v4h-8v4h-8v-4h-8v-4h-4v-8h-4z"/>
    <path fill="#ffd879" d="M28 0h4v12h2v6h2v4h4v2h6v2h12v4H46v2h-6v2h-4v4h-2v6h-2v12h-4V44h-2v-6h-2v-4h-4v-2h-6v-2H2v-4h12v-2h6v-2h4v-4h2v-6h2z"/>
    <path fill="#ab6228" d="M30 6v22l-8-1 5-3zM30 28h20l-16 4-4 15z"/>
    <path fill="#fffaac" d="M26 24h8v8h-8z"/><path fill="#943734" d="M28 26h4v4h-4z"/>
  </svg>`;
  const landscape = `<svg class="ab-scape" viewBox="0 0 240 48" aria-hidden="true" shape-rendering="crispEdges">
    <defs><g id="ab-fir"><path fill="currentColor" d="M-1 0v-3h-5v-2h2v-3h-1v-2h2v-3h1v-3h1v-3h2v3h1v3h1v3h2v2H4v3h2v2H1v3z"/></g></defs>
    <circle cx="158" cy="22" r="16" fill="#d68838"/><path fill="#ce9b5a" d="M0 30h26v-4h10v-4h14v4h20v-3h20v-4h10v5h24v-4h13v-3h12v-3h7v5h6v5h8v-4h6v-4h6v-4h5V8h5v4h5v5h4v4h4v4h10v-4h10v-4h15v31H0z"/>
    <path fill="#a3613e" d="M0 27h15v-4h10v-3h9v-4h6v-3h6v5h4v2h6v5h7v5h19v-6h4V13h-1V9h2V6h2V3h3v3h2v3h2v4h-1v6h4v-2h5v2h4v-3h2V9h-1V7h2V4h2V1h2v3h2v3h2v2h-1v24h8v-3h16v-3h12v5h17v-5h5v-3h6v-4h5v-4h4v4h5v3h3v4h7v4h15v-7h10v-4h9v28H0z"/>
    <path fill="#ffd270" d="M89 14h3v4h-3zm24 0h2v4h-2zm-14 8h2v3h-2z"/>
    <path fill="currentColor" d="M0 31h28v4h18v4h14v-3h8v-4h12v-4h12v-2h10v2h10v3h10v4h9v4h18v3h17v-3h10v-3h15v-4h14v-2h15v-3h20v21H0z"/>
    ${[8,16,25,33,40,49,61,72,130,153,172,181,192,202,210,219,229,236].map((x, i) =>
      '<use href="#ab-fir" transform="translate(' + x + ' ' + (37 + Math.round(Math.sin(x / 70) * 6)) + ') scale(' + (.6 + (i * 7 % 5) / 5) + ')"/>').join('')}
  </svg>`;
  dialog.innerHTML = `
    <div class="ab-stack">
      <section class="ab-index ab-paper">
        <div class="ab-kicker">◆ &nbsp; Книга приключения &nbsp; ◆</div>
        <input id="ab-title" aria-label="Название книги" maxlength="120" placeholder="Моё приключение">
        <div class="ab-search"><input type="search" id="ab-search" maxlength="160" aria-label="Найти в книге" placeholder="Поиск по книге…">
          <button id="ab-only-pinned" aria-pressed="false" title="Показать только страницы с закладкой">★ Закладки</button>
        </div>
        <div class="ab-line"><strong>Оглавление</strong><button id="ab-add">＋ Страница</button></div>
        <nav id="ab-contents" aria-label="Оглавление"></nav>
        ${landscape}
      </section>
      <section class="ab-leaf ab-paper">
        <div class="ab-line ab-top"><span id="ab-status" role="status"></span>
          <button id="ab-pin" aria-label="Поставить закладку" aria-pressed="false">☆</button>
          <button id="ab-mode"></button><button id="ab-close" aria-label="Закрыть книгу" title="Закрыть книгу · Esc">✕</button>
        </div>
        <div class="ab-line" id="ab-bar" role="group" aria-label="Оформление текста">
          <button data-format="bold" title="Полужирный · Ctrl+B" aria-label="Полужирный"><b>Ж</b></button>
          <button data-format="italic" title="Курсив · Ctrl+I" aria-label="Курсив"><i>К</i></button>
          <button id="ab-image" data-pixel-icon="image" title="Вставить изображение из файла или нажми Ctrl+V">Картинка</button>
          <button id="ab-link" title="Связать со сценой, боем или другой записью">↗ Ссылка</button>
          <button id="ab-more" title="Порядок и удаление страниц" aria-label="Действия со страницей">•••</button>
        </div>
        <div class="ab-text">
          <input id="ab-page-title" aria-label="Заголовок страницы" placeholder="Название главы" maxlength="120">
          <div id="ab-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Текст страницы" spellcheck="true"></div>
          <div id="ab-hint">Начни писать здесь. Вставь иллюстрацию через Ctrl+V или выдели фразу и добавь ссылку на сцену, бой или персонажа.</div>
        </div>
        <div class="ab-line ab-trail" hidden>
          <button id="ab-back" hidden>↶ К ссылке</button>
          <button id="ab-return-map" hidden>Вернуть карту игрокам</button>
        </div>
        <div class="ab-line ab-nav"><button id="ab-prev" aria-label="Предыдущая страница">← Назад</button>
          <span id="ab-number"></span><button id="ab-next" aria-label="Следующая страница">Далее →</button>
        </div>
      </section>
      <div class="ab-gutter"></div>
      <div class="ab-cover" aria-hidden="true"><div>◆</div>${emblem}<strong>Книга<br>приключения</strong><div>◆</div></div>
    </div>`;
  document.body.append(dialog);
  const picker = document.createElement('dialog');
  picker.id = 'ab-picker';
  picker.setAttribute('aria-labelledby', 'ab-heading');
  picker.innerHTML = `<div class="ab-line"><h2 id="ab-heading"></h2><button id="ab-cancel" aria-label="Закрыть">✕</button></div>
    <div id="ab-choices"></div>`;
  document.body.append(picker);
  const editor = $('ab-editor'), pageTitle = $('ab-page-title'), bookTitle = $('ab-title');
  const contents = $('ab-contents'), search = $('ab-search'), status = $('ab-status');
  const stack = dialog.querySelector('.ab-stack');
  const text = dialog.querySelector('.ab-text'), choices = $('ab-choices');
  const kinds = { scene: 'Сцена', map: 'Карта', battle: 'Бой', actor: 'Участник боя', template: 'Заготовка', note: 'Заметка', page: 'Страница', track: 'Музыка' };
  let book, campaign, references, at = 0, editing, selection, lastChange, pending = 0, invalid = false;
  const page = () => book.pages[at];
  const trail = [];
  let pinnedOnly = false;
  const pin = $('ab-pin'), onlyPinned = $('ab-only-pinned');
  const searchable = new WeakMap();
  function pageText(item) {
    if (!searchable.has(item.runs)) searchable.set(item.runs, normalize(item.runs.map(run => run.text ?? ' ').join('')));
    return searchable.get(item.runs);
  }
  const titleOf = (item, index) => item.title.trim() || 'Страница ' + (index + 1);
  const normalize = value => value.toLowerCase().replaceAll('ё', 'е');
  const reduced = () => document.documentElement.hasAttribute('data-reduced-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const message = (value, bad = false) => {
    status.textContent = value;
    status.title = value;
    status.classList.toggle('ab-warning', bad);
  };
  const button = (title, action, parent) => {
    const control = document.createElement('button');
    control.textContent = title;
    control.onclick = action;
    parent.append(control);
    return control;
  };
  function showPicker(title) {
    $('ab-heading').textContent = title;
    choices.replaceChildren();
    if (!picker.open) openDialog('ab-picker');
  }
  function save(change) {
    const serial = ++pending;
    lastChange = api.adventureBook({ ...change, expectedCampaignId: campaign, bookTitle: book.title });
    lastChange.then(result => {
      if (pending !== serial || !dialog.open) return;
      invalid = !result.ok;
      message(result.ok ? 'Автосохранение' : result.error, invalid);
    });
    return lastChange;
  }
  async function ready() {
    if (lastChange) await lastChange;
    return !invalid && dialog.open && campaignId === campaign;
  }
  const terms = () => [...new Set(normalize(search.value.trim()).split(/\s+/).filter(Boolean))];
  function index() {
    const words = terms();
    onlyPinned.setAttribute('aria-pressed', String(pinnedOnly));
    pin.setAttribute('aria-pressed', String(!!page().pinned));
    pin.textContent = page().pinned ? '★' : '☆';
    pin.title = page().pinned ? 'Убрать закладку' : 'Поставить закладку';
    pin.setAttribute('aria-label', pin.title);
    const fragment = document.createDocumentFragment();
    book.pages.forEach((item, i) => {
      const name = titleOf(item, i);
      if (pinnedOnly && !item.pinned) return;
      if (words.some(word => !normalize(name).includes(word) && !pageText(item).includes(word))) return;
      const entry = button('', () => turn(i), fragment);
      const number = document.createElement('small'), label = document.createElement('span');
      number.textContent = (i + 1).toString().padStart(2, '0');
      label.textContent = name;
      entry.title = name;
      entry.append(number, label);
      if (item.pinned) {
        const star = document.createElement('small');
        star.textContent = '★';
        star.title = 'Закладка';
        entry.append(star);
      }
      if (i === at) entry.setAttribute('aria-current', 'page');
    });
    if (!fragment.childElementCount) fragment.append(pinnedOnly && !words.length ? 'Поставь закладку кнопкой ☆ рядом с заголовком страницы.' : 'По запросу ничего не найдено');
    contents.replaceChildren(fragment);
  }
  // Highlight the actual text nodes. Marks never become part of the saved manuscript.
  function highlight(jump = false) {
    if (!CSS.highlights) return;
    CSS.highlights.delete('ab-match');
    const words = terms();
    if (editing || !words.length || !dialog.open) return;
    const marks = new Highlight();
    const nodes = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node, first;
    while ((node = nodes.nextNode()) && marks.size < 500) {
      const value = normalize(node.data);
      for (const word of words) {
        let start = 0;
        while ((start = value.indexOf(word, start)) >= 0 && marks.size < 500) {
          const range = new Range();
          range.setStart(node, start);
          range.setEnd(node, start + word.length);
          if (!first || range.compareBoundaryPoints(Range.START_TO_START, first) < 0) first = range;
          marks.add(range);
          start += word.length;
        }
      }
    }
    CSS.highlights.set('ab-match', marks);
    if (jump && first) requestAnimationFrame(() => {
      if (!dialog.open || editing || !editor.contains(first.startContainer)) return;
      const rect = first.getBoundingClientRect(), box = text.getBoundingClientRect();
      if (rect.top < box.top || rect.bottom > box.bottom) text.scrollTop += rect.top - box.top - box.height / 3;
    });
  }
  function navigation() {
    const back = $('ab-back'), map = $('ab-return-map');
    back.hidden = !trail.length;
    map.hidden = presentation?.source !== 'book';
    back.parentElement.hidden = back.hidden && map.hidden;
  }
  function mode(value) {
    editing = value;
    dialog.classList.toggle('ab-reading', !value);
    $('ab-mode').textContent = value ? 'Читать' : 'Редактировать';
    $('ab-bar').hidden = !value;
    $('ab-add').hidden = !value;
    editor.contentEditable = String(value);
    bookTitle.readOnly = pageTitle.readOnly = !value;
    hint();
    highlight();
  }
  function hint() {
    $('ab-hint').hidden = !editing || !!editor.textContent || !!editor.querySelector('img');
  }
  function fragment(run) {
    if (run.image) {
      const image = document.createElement('img');
      image.alt = 'Иллюстрация';
      image.title = 'Увеличить или показать игрокам';
      image.tabIndex = 0;
      image.setAttribute('role', 'button');
      image.src = assetURL(run.image);
      image.loading = 'lazy';
      image.dataset.asset = run.image;
      image.draggable = false;
      return image;
    }
    if (run.kind) {
      const a = document.createElement('a');
      a.href = '#';
      a.dataset.kind = run.kind;
      a.dataset.id = run.id;
      if (run.parentId) a.dataset.parentId = run.parentId;
      a.contentEditable = 'false';
      a.draggable = false;
      const ok = run.kind === 'page' ? book.pages.some(item => item.id === run.id)
        : references.some(item => item.id === run.id && item.kind === run.kind && item.parentId === run.parentId);
      a.title = ok ? kinds[run.kind] + ' · Открыть' : 'Цель удалена. Нажми, чтобы заменить ссылку';
      a.classList.toggle('ab-broken', !ok);
      a.textContent = run.text;
      return a;
    }
    let node = document.createTextNode(run.text);
    for (const tag of [run.bold && 'b', run.italic && 'i']) {
      if (!tag) continue;
      const wrapper = document.createElement(tag);
      wrapper.append(node);
      node = wrapper;
    }
    return node;
  }
  function paint() {
    selection = null;
    pageTitle.value = page().title;
    editor.replaceChildren(...page().runs.map(fragment));
    text.scrollTop = 0;
    hint();
    $('ab-prev').disabled = at === 0;
    $('ab-next').disabled = at === book.pages.length - 1;
    $('ab-number').textContent = '◆  ' + (at + 1) + ' / ' + book.pages.length + '  ◆';
    index();
    navigation();
    highlight(true);
    contents.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  // Never persist pasted markup. Normalize Chromium's block wrappers and
  // inline font tags into an allowlisted, portable sequence of runs.
  function serialize() {
    const runs = [];
    function append(value) {
      const last = runs.at(-1);
      if (last && !value.kind && !last.kind && !last.image && !value.image &&
          last.bold === value.bold && last.italic === value.italic) last.text += value.text;
      else runs.push(value);
    }
    function visit(node, attrs) {
      if (node.nodeType === Node.TEXT_NODE) { if (node.data) append({ text: node.data, ...attrs }); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.matches('img[data-asset]')) { append({ image: node.dataset.asset }); return; }
      if (node.matches('a[data-kind]')) { append({ text: node.textContent, ...node.dataset }); return; }
      if (node.tagName === 'BR') {
        if (node.parentNode.childNodes.length > 1) append({ text: '\n' });
        return;
      }
      const style = { ...attrs };
      if (node.matches('b,strong') || node.style.fontWeight === 'bold') style.bold = true;
      if (node.matches('i,em') || node.style.fontStyle === 'italic') style.italic = true;
      if (node.matches('div,p') && node.previousSibling) append({ text: '\n' });
      for (const child of node.childNodes) visit(child, style);
    }
    for (const child of editor.childNodes) visit(child, {});
    return runs;
  }
  function write() {
    if (!editing || !dialog.open || campaign !== campaignId) return;
    const target = page();
    const refresh = target.title !== pageTitle.value || search.value;
    book.title = bookTitle.value;
    target.title = pageTitle.value;
    target.runs = serialize();
    if (refresh) index();
    hint();
    save({ action: 'write', ...target });
  }
  function rememberSelection() {
    const current = getSelection();
    if (dialog.open && current.rangeCount && editor.contains(current.anchorNode) && editor.contains(current.focusNode)) {
      selection = current.getRangeAt(0).cloneRange();
    }
  }
  function restoreSelection() {
    editor.focus({ preventScroll: true });
    if (!selection || !editor.contains(selection.commonAncestorContainer)) {
      selection = document.createRange();
      selection.selectNodeContents(editor);
      selection.collapse(false);
    }
    const current = getSelection();
    current.removeAllRanges();
    current.addRange(selection);
  }
  function insert(run) {
    if (!editing || !dialog.open) return;
    restoreSelection();
    document.execCommand('insertHTML', false, fragment(run).outerHTML + (run.kind ? '&nbsp;' : ''));
    rememberSelection();
  }
  async function importImage(request) {
    const target = page(), result = await request;
    if (!dialog.open || page() !== target || campaign !== campaignId || result.canceled) return;
    if (!result.asset) return message(result.error || 'Изображение не найдено', true);
    insert({ image: result.asset });
  }
  function flip(direction) {
    soundTools.playBook();
    stack.querySelector('.ab-flip')?.remove();
    if (reduced()) return;
    const sheet = document.createElement('div');
    sheet.className = 'ab-flip ab-paper' + (direction < 0 ? ' reverse' : '');
    sheet.setAttribute('aria-hidden', 'true');
    const copy = text.cloneNode(true);
    copy.querySelectorAll('[id]').forEach(node => { node.removeAttribute('id'); });
    copy.querySelectorAll('[contenteditable]').forEach(node => node.removeAttribute('contenteditable'));
    sheet.append(copy);
    sheet.inert = true;
    stack.append(sheet);
    copy.scrollTop = text.scrollTop;
    sheet.onanimationend = () => sheet.remove();
  }
  async function turn(next) {
    if (next < 0 || next >= book.pages.length || next === at || !await ready()) return;
    flip(next - at);
    at = next;
    save({ action: 'select', id: page().id });
    paint();
  }
  async function changePage(action, delta) {
    if (!await ready()) return;
    const id = page().id;
    const newId = action === 'insert' ? crypto.randomUUID() : undefined;
    const response = await save({ action, id, delta, newId });
    if (!response.ok || !dialog.open) { invalid = false; return; }
    flip(action === 'remove' ? -1 : delta ?? 1);
    if (action === 'insert') {
      book.pages.splice(++at, 0, { id: newId, title: '', runs: [] });
    } else if (action === 'remove') {
      book.pages.splice(at, 1);
      at = Math.min(at, book.pages.length - 1);
    } else {
      const to = at + delta;
      [book.pages[at], book.pages[to]] = [book.pages[to], book.pages[at]];
      at = to;
    }
    search.value = '';
    pinnedOnly = false;
    paint();
    if (action === 'insert') pageTitle.focus();
  }
  function more() {
    showPicker('Страница ' + (at + 1));
    const act = (action, delta) => { closeDialog(picker); changePage(action, delta); };
    button('↑ Переместить выше', () => act('move', -1), choices).disabled = at === 0;
    button('↓ Переместить ниже', () => act('move', 1), choices).disabled = at === book.pages.length - 1;
    button('Удалить страницу…', () => {
      choices.replaceChildren('Удалить страницу «' + titleOf(page(), at) + '» вместе с её содержимым?');
      button('Отмена', () => closeDialog(picker), choices).focus();
      button('Удалить', () => act('remove'), choices);
    }, choices).disabled = book.pages.length === 1;
  }
  function chooseLink(replace) {
    const selected = replace?.textContent ?? selection?.toString().trim();
    showPicker(replace ? 'Заменить ссылку' : 'Вставить ссылку');
    const caption = document.createElement('input'), type = document.createElement('select');
    caption.setAttribute('aria-label', 'Текст ссылки');
    caption.placeholder = 'Текст ссылки или название цели';
    caption.value = selected || '';
    caption.maxLength = 180;
    const filter = document.createElement('input');
    filter.type = 'search';
    filter.placeholder = 'Поиск по названиям…';
    filter.setAttribute('aria-label', 'Поиск цели');
    type.setAttribute('aria-label', 'Вид ссылки');
    type.add(new Option('Все разделы', ''));
    for (const [value, title] of Object.entries(kinds)) type.add(new Option(title, value));
    if (replace) type.value = replace.dataset.kind;
    const rows = document.createElement('div');
    rows.className = 'ab-targets';
    const all = [...references, ...book.pages.flatMap((item, i) =>
      i === at ? [] : [{ kind: 'page', id: item.id, title: titleOf(item, i) }])];
    function list() {
      const query = normalize(filter.value.trim());
      rows.replaceChildren();
      for (const item of all) {
        if (type.value && type.value !== item.kind) continue;
        if (query && !normalize(item.title + ' ' + (item.detail || '')).includes(query)) continue;
        const control = button('', () => {
          closeDialog(picker);
          const run = { ...item, text: caption.value.trim() || item.title };
          if (replace) {
            if (!editor.contains(replace) || !dialog.open) return;
            replace.replaceWith(fragment(run));
            selection = null;
            write();
          } else insert(run);
        }, rows);
        const tag = document.createElement('small');
        tag.textContent = kinds[item.kind] + (item.detail ? ' · ' + item.detail : '');
        control.append(tag, item.title);
      }
      if (!rows.childElementCount) rows.append('Нет подходящих записей. Создай нужную запись в ширме.');
    }
    filter.oninput = type.onchange = list;
    choices.append(caption, type, filter, rows);
    list();
    filter.focus();
  }
  async function follow({ kind, id, parentId }) {
    if (!await ready()) return;
    const missing = () => message('Запись удалена. Выбери новую ссылку.', true);
    if (kind === 'page') {
      const i = book.pages.findIndex(item => item.id === id);
      if (i < 0) return missing();
      if (i !== at) {
        trail.push({ id: page().id, top: text.scrollTop });
        if (trail.length > 100) trail.shift();
        return turn(i);
      }
      return;
    }
    if (!references.some(item => item.kind === kind && item.id === id && item.parentId === parentId)) return missing();
    if (kind === 'track') {
      const result = await dispatch('music:play', { id });
      return message(result.error || 'Воспроизведение началось', !result.ok);
    }
    closeDialog(dialog);
    if (kind === 'scene') return sessionTools.openScene(state.scenes.find(item => item.id === id));
    if (kind === 'note') return openStoryNote(id);
    if (kind === 'template') {
      const template = state.library.find(item => item.id === id);
      if (template) openCombatantEditor(template, true);
      return;
    }
    if (kind === 'map') {
      if ((await dispatch('map:select', { id }))?.ok && expanded && expanded !== 'map') await expandPanel(expanded);
      return;
    }
    if (kind === 'actor' || kind === 'battle') {
      if (!(await dispatch('battle:select', { id: parentId ?? id }))?.ok) return;
      if (kind === 'actor') {
        const sent = detached.includes('combat') && (await result(api.workspaceCommand({ panel: 'combat', command: 'actor', id })))?.sent;
        if (!sent) await focusCombatant(id);
      } else if (expanded && expanded !== 'combat') await expandPanel(expanded);
    }
  }
  function inspect(element) {
    const image = element.matches('img');
    showPicker(image ? 'Иллюстрация' : element.textContent);
    if (image) {
      const preview = element.cloneNode();
      preview.loading = 'eager';
      choices.append(preview);
      const show = button('Показать игрокам', async () => {
        if (!await ready()) return;
        show.disabled = true;
        const ok = await presentImage({ source: 'book', id: element.dataset.asset });
        show.disabled = false;
        if (ok) { closeDialog(picker); navigation(); }
      }, choices);
      show.id = 'ab-show-image';
      show.className = 'primary-button';
      show.dataset.pixelIcon = 'image';
    } else {
      const broken = element.classList.contains('ab-broken');
      if (broken) {
        message('Запись удалена. Выбери новую ссылку.', true);
        choices.append('Связанная запись удалена. Можно выбрать новую цель и сохранить подпись.');
      }
      else button('Открыть · ' + kinds[element.dataset.kind], () => {
        closeDialog(picker);
        follow(element.dataset);
      }, choices);
      button('Заменить ссылку', () => {
        if (!editing) mode(true);
        chooseLink(element);
      }, choices).id = 'ab-relink';
    }
    if (!editing) return;
    button(image ? 'Убрать со страницы' : 'Убрать ссылку, оставить текст', () => {
      closeDialog(picker);
      selection = document.createRange();
      selection.selectNode(element);
      restoreSelection();
      if (image) document.execCommand('delete');
      else document.execCommand('insertText', false, element.textContent);
    }, choices);
  }

  async function open(id, query = '') {
    const expectedCampaignId = campaignId;
    const result = await api.adventureBook({ action: 'open', expectedCampaignId });
    if (!result.ok) return toast(result.error);
    if (dialog.open || expectedCampaignId !== campaignId) return;
    campaign = expectedCampaignId;
    book = result.book;
    at = book.pages.findIndex(item => item.id === (id ?? book.current));
    if (at < 0) return toast('Страница больше не существует');
    trail.length = 0;
    pinnedOnly = false;
    references = result.references;
    pending++;
    lastChange = null;
    invalid = false;
    message('Автосохранение');
    bookTitle.value = book.title;
    search.value = query;
    mode(!page().runs.length);
    paint();
    openDialog(dialog.id);
    if (id && book.current !== id) save({ action: 'select', id });
    highlight(true);
    soundTools.playBook(true);
    $('ab-mode').focus({ preventScroll: true });
    contents.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  $('adventure-book').onclick = () => open();
  onlyPinned.onclick = () => { pinnedOnly = !pinnedOnly; index(); };
  pin.onclick = async () => {
    if (!await ready()) return;
    const target = page();
    pin.disabled = true;
    const response = await save({ action: 'pin', id: target.id });
    pin.disabled = false;
    if (response.ok && dialog.open) { target.pinned = !target.pinned; index(); }
    else if (!response.ok) invalid = false;
  };
  $('ab-back').onclick = async () => {
    if (!await ready()) return;
    while (trail.length) {
      const { id, top } = trail.pop();
      const next = book.pages.findIndex(item => item.id === id);
      if (next < 0) continue;
      await turn(next);
      text.scrollTop = top;
      break;
    }
    navigation();
  };
  $('ab-return-map').onclick = async () => { await presentImage({ source: 'map' }); navigation(); };
  dialog.addEventListener('presentationchange', navigation);
  $('ab-cancel').onclick = () => closeDialog(picker);
  $('ab-close').onclick = async () => { if (await ready()) closeDialog(dialog); };
  dialog.oncancel = event => { event.preventDefault(); $('ab-close').click(); };
  dialog.onclose = () => {
    syncRemoteBounds();
    selection = null;
    editor.replaceChildren();
    contents.replaceChildren();
    stack.querySelector('.ab-flip')?.remove();
    CSS.highlights?.delete('ab-match');
    references = book = null;
  };
  picker.onclose = () => { syncRemoteBounds(); choices.replaceChildren(); };
  $('ab-mode').onclick = () => mode(!editing);
  $('ab-more').onclick = more;
  $('ab-link').onclick = () => chooseLink();
  $('ab-image').onclick = () => importImage(api.importFile('image'));
  $('ab-add').onclick = () => changePage('insert');
  $('ab-prev').onclick = () => turn(at - 1);
  $('ab-next').onclick = () => turn(at + 1);
  search.oninput = () => { index(); highlight(); };
  editor.oninput = pageTitle.oninput = bookTitle.oninput = write;
  document.addEventListener('selectionchange', () => { if (dialog.open && !picker.open) rememberSelection(); });
  $('ab-bar').onmousedown = event => { event.preventDefault(); rememberSelection(); };
  dialog.querySelectorAll('[data-format]').forEach(control => {
    control.onclick = () => { restoreSelection(); document.execCommand(control.dataset.format); };
  });
  editor.onclick = event => {
    const target = event.target.closest('a[data-kind],img[data-asset]');
    if (!target) return;
    event.preventDefault();
    if (target.tagName === 'A' && !target.classList.contains('ab-broken') && (!editing || event.ctrlKey || event.metaKey)) follow(target.dataset);
    else inspect(target);
  };
  editor.onkeydown = event => {
    if (event.target.matches('img[data-asset]') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      inspect(event.target);
    }
  };
  editor.onpaste = event => {
    event.preventDefault();
    if (!editing) return;
    if (event.clipboardData.files.length) importImage(api.pasteImage());
    else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
  };
  editor.ondragover = event => event.preventDefault();
  editor.ondrop = event => {
    event.preventDefault();
    event.stopPropagation();
    if (editing && event.dataTransfer.files.length) importImage(api.importDrop(event.dataTransfer.files[0], 'image'));
  };
  dialog.onkeydown = event => {
    if (event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
      event.preventDefault();
      write();
      return;
    }
    if (editing || event.target === search || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      turn(at + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  };
  return open;
}
