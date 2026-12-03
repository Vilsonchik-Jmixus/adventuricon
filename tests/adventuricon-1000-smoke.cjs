const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

async function main() {
  const directory = path.resolve('test-results', 'adventuricon-1000-' + Date.now());
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_SYSTEM_SETUP_TEST: '1', DM_SCREEN_DATA: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const launch = () => _electron.launch({ executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const capture = async (target, file) => {
      if (process.env.DM_SCREEN_CAPTURE) await target.screenshot({ path: path.join(directory, file + '.png'), animations: 'disabled' });
    };
    const showForScreenshots = async () => {
      if (process.env.DM_SCREEN_CAPTURE) await app.evaluate(({ BrowserWindow }) => {
        const owner = BrowserWindow.getAllWindows()[0];
        owner.setSize(1380, 900);
        owner.showInactive();
      });
    };
    await showForScreenshots();
    const state = () => page.evaluate(async () => (await dm.init()).state);
    const dispatch = (type, payload) => page.evaluate(async ([type, payload]) => {
      const response = await dm.dispatch(type, payload);
      if (!response.ok) throw Error(response.error);
      return (await dm.init()).state;
    }, [type, payload]);
    const setup = page.locator('#rules-settings-dialog');
    const rule = name => setup.locator('[name="' + name + '"]');
    await expect(setup).toBeVisible();
    await expect(setup.locator('h2')).toHaveText('Выбери НРИ-систему');
    await expect(rule('custom').locator('option')).toHaveCount(9);
    await page.keyboard.press('Escape');
    await expect(setup).toBeVisible();
    await rule('custom').selectOption('fate-core');
    await setup.locator('button[type=submit]').click();
    await expect(setup).toBeHidden();
    assert.equal((await state()).rules.id, 'fate-core');

    await page.click('#screen-settings');
    const themes = page.locator('#screen-themes .screen-theme');
    assert.ok((await themes.allTextContents()).every(name => name.trim().split(/\s+/).length === 2));
    await themes.filter({ hasText: 'Бетонные сумерки' }).click();
    await page.selectOption('#interface-density', 'compact');
    await page.selectOption('#interface-text', 'large');
    await page.check('[data-screen-option="contrast"]');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'doomer');
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
    await capture(page.locator('#screen-settings-dialog'), 'themes');
    await page.uncheck('[data-screen-option="contrast"]');
    await page.click('#open-rules-settings');
    await rule('custom').selectOption('custom');
    await rule('title').fill('Quantum Space');
    await setup.locator('summary').filter({ hasText: 'Сайты и подразделы' }).click();
    const reference = setup.locator('[data-role=reference]'), sheets = setup.locator('[data-role=sheets]');
    await reference.locator('[data-site-title]').fill('Правила экипажа');
    await reference.locator('[data-site-url]').fill('https://rules.example/guide');
    await reference.getByRole('button', { name: 'Подраздел' }).click();
    const shortcut = reference.locator('.profile-shortcut');
    await shortcut.locator('[data-site-title]').fill('Манёвры');
    await shortcut.locator('[data-site-url]').fill('https://rules.example/moves');
    await sheets.locator('[data-site-title]').fill('Листы экипажа');
    await sheets.locator('[data-site-url]').fill('https://crew.example/');
    await setup.locator('button[type=submit]').click();
    await expect(setup).toBeHidden();
    await expect(page.locator('[data-reference-tab=info]')).toHaveText('Правила экипажа');
    await expect(page.locator('#reference-links')).toHaveText('Манёвры');
    assert.equal((await state()).rules.sheets.title, 'Листы экипажа');

    await page.click('#open-random-tables');
    await page.selectOption('#table-pack', 'all');
    await expect(page.locator('#table-options [data-pixel-icon]')).toHaveCount(30);
    await page.fill('#table-search', 'дикая');
    await expect(page.locator('#table-title')).toHaveText('Дикая магия');
    await page.fill('#table-die', '100');
    await page.click('#table-roll');
    await expect(page.locator('#table-roll-value')).toHaveText(/^1d100 → \d+$/);
    const clue = await page.locator('#table-result-text').textContent();
    await capture(page.locator('[data-panel="info"]'), 'random-tables');
    await page.click('#table-note');
    await expect.poll(async () => (await state()).story.notes.length).toBe(1);
    const note = (await state()).story.notes[0];
    assert.equal(note.body, clue);
    await page.click('[data-map-group="scene"]');
    await page.click('#map-pin-note-shortcut');
    await page.fill('#map-note-caption', 'Вход в архив');
    await page.locator('#map-note-form button[type=submit]').click();
    await expect(page.locator('#placement-hint')).toContainText('Вход в архив');
    await page.locator('#map-viewport').click({ position: { x: 90, y: 120 } });
    const pin = page.locator('#map-note-pins button');
    await expect(pin).toHaveText('Вход в архив');
    await pin.click();
    await expect(page.locator('.story-note.revealed')).toContainText(clue);

    await page.click('#map-settings');
    await page.selectOption('#grid-form [name=gridType]', 'hex-point');
    await expect(page.locator('#grid-preview .map-grid')).toHaveCSS('background-image', /data:image\/svg/);
    await capture(page.locator('#grid-dialog'), 'hex-grid');
    await page.locator('#grid-form button[type=submit]').click();
    await expect(page.locator('#grid-dialog')).toBeHidden();
    const mapId = (await state()).activeMapId;
    assert.equal((await state()).map.gridType, 'hex-point');
    await dispatch('template:add', { kind: 'circle', x: 120, y: 120, feet: 15 });
    await page.locator('#map-templates [data-template-handle]').first().click({ button: 'right' });
    const template = page.locator('#map-template-dialog');
    await expect(template).toBeVisible();
    await template.locator('[name=distance]').fill('8');
    await template.locator('button[type=submit]').click();
    await expect(template).toBeHidden();
    await expect.poll(async () => (await state()).templates[0].feet).toBe(40);

    await page.click('#map-add-floor');
    await page.fill('#text-dialog-input', 'Подвал');
    await page.click('#text-dialog-submit');
    await expect(page.locator('#map-floor option')).toHaveCount(2);
    await page.selectOption('#map-floor', mapId);
    await expect(pin).toHaveCount(1);

    await page.click('#open-session-scenes');
    await page.click('#new-session-scene');
    const scene = page.locator('#session-scene-form');
    await scene.locator('[name=title]').fill('У архива');
    await scene.locator('[name=ready-map]').check();
    await scene.locator('#scene-show-source').selectOption('location:doomer-yard');
    await scene.locator('#scene-show-add').click();
    await scene.locator('#scene-show-queue input').fill('Двор пятиэтажек');
    await scene.locator('button[type=submit]').click();
    await page.locator('#session-scene-list .session-scene button').first().click();
    await page.click('#open-scene-presentation');
    await expect(page.locator('#next-show-image')).toHaveAttribute('src', /doomer-yard-thumb\.webp$/);
    const opening = app.waitForEvent('window');
    await page.click('#present-next-scene-image');
    const player = await opening;
    await expect(player.locator('#player-scene-caption')).toHaveText('Двор пятиэтажек');
    await expect(player.locator('#map-note-pins button')).toHaveCount(0);
    await expect(player.locator('#presented-image')).toHaveAttribute('src', /doomer-yard\.webp$/);
    await page.click('#return-scene-map');
    await expect(player.locator('#player-art')).toBeHidden();
    assert.deepEqual(errors, []);

    await app.close();
    const saved = JSON.parse(await fs.readFile(path.join(directory, 'campaign.json'), 'utf8'));
    assert.equal(saved.rules.name, 'Quantum Space');
    assert.equal(saved.scenes[0].showQueue[0].id, 'doomer-yard');
    app = await launch();
    page = await app.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await showForScreenshots();
    await expect(page.locator('#version')).toHaveText('v' + require('../package.json').version);
    await expect(page.locator('#rules-settings-dialog')).toBeHidden();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'doomer');
    assert.equal((await state()).rules.sheets.title, 'Листы экипажа');

    await page.click('#show-gallery');
    await page.click('#gallery-show-locations');
    await page.fill('#location-search', 'хрущевка');
    await expect(page.locator('#location-list [data-location-id]')).toHaveCount(10);
    await page.locator('[data-location-id="doomer-yard"]').click();
    await page.click('#favorite-location');
    await page.click('#location-favorites');
    await expect(page.locator('#location-list [data-location-id]')).toHaveCount(1);

    const big = randomUUID() + '.png';
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 4096;
      canvas.height = 3072;
      const g = canvas.getContext('2d');
      for (let x = 0; x < canvas.width; x += 128) {
        g.fillStyle = x % 256 === 0 ? '#334146' : '#aa946a';
        g.fillRect(x, 0, 128, canvas.height);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await fs.writeFile(path.join(directory, 'assets', big), Buffer.from(png, 'base64'));
    await dispatch('map:image', { image: big });
    await dispatch('map:settings', { zoom: 1.25 });
    await expect.poll(() => page.locator('#map-art-tiles img').count()).toBeGreaterThan(0);
    const old = await page.locator('#map-art-tiles img').first().getAttribute('src');
    await page.locator('#map-viewport').evaluate(view => view.scrollTo(1900, 1400));
    await expect(page.locator('#map-art-tiles img').first()).not.toHaveAttribute('src', old);
    assert.equal(await page.evaluate(async () => {
      const image = new Image();
      image.src = 'dm://app/assets/' + (await dm.init()).state.map.image + '?thumb=1';
      await image.decode();
      return image.naturalWidth;
    }), 256);
    const fighters = (await dispatch('combatant:add', { role: 'player', name: 'Проводник', maxHp: 14, hp: 9 })).combatants;
    await dispatch('combat:next');
    await expect(page.locator('#end-combat')).toBeVisible();
    await capture(page.locator('.combat-flow'), 'turn-controls');
    await page.click('#end-combat');
    const end = page.locator('#end-combat-dialog');
    await expect(end).toHaveAccessibleName('Завершить бой?');
    await expect(end.getByRole('button', { name: 'Отмена' })).toBeFocused();
    await capture(end, 'end-combat');
    await page.keyboard.press('Escape');
    await expect(end).toBeHidden();
    assert.equal((await state()).turn, fighters[0].id);
    await page.click('#end-combat');
    await end.getByRole('button', { name: 'Завершить бой' }).click();
    await expect(end).toBeHidden();
    const finished = await state();
    assert.equal(finished.turn, null);
    assert.equal(finished.combatants[0].hp, 9);
    const distant = await page.evaluate(async () => {
      for (let i = 0; i < 72; i++) {
        const reply = await dm.dispatch('story:save', { title: 'Ветка ' + i, body: 'Реплика',
          x: 2500 * i, y: 1700 * i });
        if (!reply.ok) throw Error(reply.error);
      }
      return (await dm.init()).state.story.notes.at(-1).id;
    });
    await page.click('#show-notes');
    await expect.poll(() => page.locator('#story-cards .story-note').count()).toBeLessThan(12);
    await page.locator('#map-viewport').evaluate(view => view.scrollTo(0, 0));
    await dispatch('map:pin', { noteId: distant, title: 'Ветка вдалеке', x: 120, y: 80 });
    const distantPin = page.getByRole('button', { name: 'Открыть заметку «Ветка вдалеке»' });
    await distantPin.click();
    await expect(page.locator('.story-note.revealed')).toContainText('Ветка 71');
    await distantPin.click({ button: 'right' });
    const removePin = page.locator('#remove-map-pin-dialog');
    const cancelRemovePin = removePin.getByRole('button', { name: 'Отмена' });
    await expect(removePin).toHaveAccessibleName('Убрать метку с карты?');
    await expect(removePin).toHaveAccessibleDescription('Ветка вдалеке');
    await expect(cancelRemovePin).toBeFocused();
    await capture(removePin, 'remove-map-pin');
    await page.keyboard.press('Escape');
    await expect(removePin).toBeHidden();
    await expect(distantPin).toBeFocused();
    await distantPin.click({ button: 'right' });
    await removePin.getByRole('button', { name: 'Убрать метку' }).click();
    await expect(removePin).toBeHidden();
    await expect(distantPin).toHaveCount(0);
    assert.ok((await state()).story.notes.some(item => item.id === distant));
    assert.deepEqual(errors, []);
    console.log('PASS: first-run setup, custom sites, themes, table-to-note, map pin, hex grid, edited template, floors and player scene queue.');
    if (process.env.DM_SCREEN_CAPTURE) console.log(directory);
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
