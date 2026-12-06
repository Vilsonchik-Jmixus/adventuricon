const { _electron, expect } = require('playwright/test');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_REMOTE_TEST: '1',
    DM_SCREEN_DATA: path.resolve('test-results', 'workspace-800-' + Date.now()) };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({ executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env });
  try {
    await app.evaluate(({ session }) => {
      for (const partition of ['persist:dm-info', 'persist:dm-characters', 'persist:dm-custom', 'dm-web']) {
        session.fromPartition(partition).protocol.handle('https', request => new Response(
          '<!doctype html><title>Site fixture</title><p>' + new URL(request.url).hostname + '</p>',
          { headers: { 'Content-Type': 'text/html' } }
        ));
      }
    });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await expect(page.locator('#screen-settings')).toBeVisible();
    const settings = async id => { await page.click('#screen-settings'); await page.click('#' + id); };
    await settings('open-site-settings');
    await page.uncheck('[name="showRules"]');
    await page.uncheck('[name="showSheets"]');
    await page.click('#add-configured-site');
    await page.locator('[name="site-title"]').nth(0).fill('Правила экипажа');
    await page.locator('[name="site-url"]').nth(0).fill('https://rules.example/guide');
    await page.click('#add-configured-site');
    await page.locator('[name="site-title"]').nth(1).fill('Листы экипажа');
    await page.locator('[name="site-url"]').nth(1).fill('https://crew.example/');
    await page.locator('[data-site-up]').nth(1).click();
    await page.click('#site-settings-form [type="submit"]');
    await expect(page.locator('[data-reference-tab="info"]')).toBeHidden();
    await expect(page.locator('#show-sheets')).toBeHidden();
    const pinned = page.locator('#reference-extra-tabs [data-reference-tab]');
    await expect(pinned).toHaveText(['Листы экипажа', 'Правила экипажа']);
    await expect(page.locator('#reference-extra-tabs [data-close-reference-tab]')).toHaveCount(0);
    await pinned.nth(1).click();
    await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents()
      .some(wc => wc.getURL() === 'https://rules.example/guide' && wc.getTitle() === 'Site fixture'))).toBe(true);

    await settings('open-rules-settings');
    const rule = name => page.locator(`#rules-settings-form [name="${name}"]`);
    await rule('custom').selectOption('custom');
    await rule('title').fill('Quantum Space');
    await rule('cell').fill('2');
    await rule('unit').fill('м');
    await rule('health').fill('Здоровье');
    await rule('resource').fill('Щит');
    await rule('conditions').fill('Перегрев\nРазгерметизация');
    await page.click('#rules-settings-form [type="submit"]');

    await page.click('#add-combatant');
    await page.fill('#combatant-form [name="name"]', 'Капитан');
    await page.selectOption('#combatant-role', 'player');
    await page.fill('#combatant-form [name="maxResource"]', '8');
    await page.fill('#combatant-form [name="resource"]', '5');
    await expect(page.locator('#actor-vision-label')).toHaveText('12 м');
    await page.click('#editor-submit');
    await expect(page.locator('.combat-resource')).toHaveText('Щит · 5 / 8');
    await page.locator('[data-conditions]').click();
    await page.getByLabel('Перегрев', { exact: true }).check();
    await page.click('#condition-form [type="submit"]');
    await expect(page.locator('.card-conditions')).toContainText('Перегрев');
    const setup = await page.evaluate(async () => {
      const { state } = await dm.init();
      const id = state.combatants[0].id;
      const response = await dm.dispatch('token:add', { id, col: 0, row: 1 });
      if (!response.ok) throw Error(response.error);
      const revealed = await dm.dispatch('token:visibility', { id, hidden: false });
      if (!revealed.ok) throw Error(revealed.error);
      return id;
    });

    await page.click('[data-map-group="measure"]');
    await expect(page.locator('[data-map-tool="line"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-map-tool="line"]')).toBeHidden();

    await page.click('[data-map-group="scene"]');
    await page.click('#draw-map-zone');
    const points = await page.evaluate(() => {
      const rect = viewport.getBoundingClientRect();
      return [[128, 64], [256, 192]].map(([x, y]) => {
        const point = MapGeometry.transform(boardProjection.matrix, x * boardLayout.zoom, y * boardLayout.zoom);
        return { x: rect.x + point.x - viewport.scrollLeft, y: rect.y + point.y - viewport.scrollTop };
      });
    });
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    await page.mouse.move(points[1].x, points[1].y, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('#zone-dialog')).toBeVisible();
    await page.fill('#zone-form [name="title"]', 'Шлюз');
    await page.fill('#zone-form [name="message"]', 'Проверка давления');
    await page.click('#zone-form [type="submit"]');
    await expect(page.locator('#map-zones [data-zone]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.evaluate(async id => {
      const response = await dm.dispatch('token:move', { id, col: 3, row: 1 });
      if (!response.ok) throw Error(response.error);
    }, setup);
    await expect(page.locator('#toast')).toContainText('Проверка давления');
    assert.equal(await page.evaluate(async () => (await dm.init()).state.zones[0].fired), true);

    const detached = app.waitForEvent('window');
    await page.click('[data-detach="map"]');
    const player = await detached;
    await expect(player.locator('#version')).toHaveText(`v${require('../package.json').version}`);
    const publicState = await player.evaluate(async () => (await dm.init()).state);
    assert.equal(publicState.rules.unit, 'м');
    assert.equal(publicState.zones, undefined);
    assert.equal(publicState.sites, undefined);
    assert(!JSON.stringify(publicState).includes('Проверка давления'));

    const original = await page.evaluate(async () => (await dm.init()).campaignId);
    await page.evaluate(() => dm.campaign({ action: 'create', name: 'Чистая кампания' }));
    await expect(pinned).toHaveCount(0);
    await expect(page.locator('#show-sheets')).toBeVisible();
    await page.evaluate(id => dm.campaign({ action: 'select', id }), original);
    await expect(pinned).toHaveText(['Листы экипажа', 'Правила экипажа']);
    assert.equal(await page.evaluate(async () => (await dm.init()).state.rules.name), 'Quantum Space');
    await app.evaluate(({ BrowserWindow }) => {
      const master = BrowserWindow.getAllWindows().find(window => !window.webContents.getURL().includes('panel='));
      master.setSize(940, 680);
    });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(940);
    await page.click('[data-map-group="scene"]');
    await page.locator('#paste-map').click({ trial: true });
    assert.deepEqual(errors, []);
    console.log('PASS: campaign sites, custom rules, compact tool menus, zone drawing and activation, player isolation.');
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
