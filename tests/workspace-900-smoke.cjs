const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');

async function main() {
  const directory = path.resolve('test-results', 'workspace-900-' + Date.now());
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_DATA: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({ executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env });
  try {
    const page = await app.firstWindow();
    if (process.env.DM_SCREEN_CAPTURE) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive());
    }
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const { version } = require('../package.json');
    await expect(page.locator('#version')).toHaveText(`v${version}`);
    const log = page.locator('#release-log-dialog');
    const art = page.locator('#release-log-art');
    await expect(art).not.toHaveAttribute('src', /.+/);
    await page.locator('#open-release-log').press('Enter');
    await expect(log).toBeVisible();
    await expect(log.locator('details[open]')).toHaveAttribute('data-version', version);
    assert.ok(await log.locator('details').count() >= 36, 'The release archive includes earlier versions');
    await expect(log.locator('summary').filter({ hasText: 'Новый облик Адвентурикона' })).toBeVisible();
    await expect.poll(() => art.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    const older = log.locator('summary').filter({ hasText: 'Свои сайты, правила и зоны' });
    await older.press('Enter');
    await expect(log.locator('details[open]')).toHaveCount(2);
    await older.press('Enter');
    const search = log.locator('#release-log-search');
    await search.fill('5.2.1');
    await expect(log.locator('details:visible')).toHaveCount(1);
    await expect(log.locator('details:visible')).toContainText('512 пикселей');
    await search.fill('прототип');
    await expect(log.locator('details:visible')).toHaveCount(1);
    await expect(log.locator('details:visible')).toContainText('0.1.0');
    await search.fill('8.1.0');
    await expect(log.locator('#release-log-empty')).toBeVisible();
    await search.clear();
    if (process.env.DM_SCREEN_CAPTURE) await log.screenshot({ path: path.join(directory, 'release-log.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(log).toBeHidden();
    await expect(page.locator('#open-release-log')).toBeFocused();
    await expect(page.locator('#updates')).toBeVisible();

    await page.click('#screen-settings');
    const settings = page.locator('#screen-settings-dialog');
    await expect(settings.locator('legend')).toHaveText([
      'Цветовая тема', 'Приветствие и подсказки', 'Кампания и управление',
      'Жетоны на карте', 'Скачивание музыки', '8-битные звуки',
    ]);
    await page.selectOption('#welcome-illustration', 'tavern');
    await page.click('#preview-welcome');
    await expect(page.locator('#welcome-art-image')).toHaveAttribute('src', 'assets/welcome-tavern.webp');
    await page.click('#welcome-release-log');
    await expect(page.locator('#welcome-dialog')).toBeHidden();
    await expect(log).toBeVisible();
    await page.keyboard.press('Escape');
    await page.click('#screen-settings');
    await expect(page.locator('#welcome-illustration')).toHaveValue('tavern');
    await page.selectOption('#welcome-illustration', 'study');
    await page.click('#preview-welcome');
    await expect(page.locator('#welcome-art-image')).toHaveAttribute('src', 'assets/welcome-cartographer.webp');
    await expect.poll(() => page.locator('#welcome-art-image').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    if (process.env.DM_SCREEN_CAPTURE) {
      await page.locator('#welcome-dialog').screenshot({ path: path.join(directory, 'welcome.png'), animations: 'disabled' });
    }
    await page.keyboard.press('Escape');

    await page.evaluate(async () => {
      for (const name of ['Ария', 'Бран', 'Сова']) {
        const reply = await dm.dispatch('combatant:add', { role: 'player', name, maxHp: 14 });
        if (!reply.ok) throw new Error(reply.error);
      }
    });
    const list = page.locator('#combat-list');
    const names = list.locator('.combat-name');
    await expect(names).toHaveText(['Ария', 'Бран', 'Сова']);
    const arya = list.locator('.combat-card').filter({ hasText: 'Ария' });
    const hpInput = page.locator('#combat-hp-form input');
    await page.click('#toggle-combat-filter');
    await arya.locator('[data-hp-action]').click();
    await hpInput.fill('-2');
    await page.fill('#combat-search', 'бран');
    await expect(names).toHaveText(['Бран']);
    await page.fill('#combat-search', '');
    await arya.locator('[data-hp-action]').click();
    await expect(hpInput).toHaveValue('-2');
    await arya.locator('[data-combat-more]').click();
    await page.click('#combatant-move-down');
    await expect(names).toHaveText(['Бран', 'Ария', 'Сова']);
    await arya.locator('[data-hp-action]').click();
    await expect(hpInput).toHaveValue('-2');
    await page.keyboard.press('Escape');
    await expect(page.locator('#combat-hp-popover')).toBeHidden();
    await page.click('#toggle-combat-filter');
    const normalHeight = (await arya.boundingBox()).height;
    await list.dispatchEvent('wheel', { ctrlKey: true, deltaY: 120 });
    await expect(list).toHaveAttribute('data-roster-density', 'compact');
    await expect.poll(async () => (await arya.boundingBox()).height).toBeLessThan(normalHeight);
    await expect.poll(() => page.evaluate(async () => (await dm.init()).desktop.combatDensity)).toBe('compact');
    await page.click('#open-combat-view');
    await page.selectOption('#combat-density', 'fit');
    await expect.poll(() => page.evaluate(async () => (await dm.init()).desktop.combatDensity)).toBe('fit');
    await page.keyboard.press('Escape');
    await expect(page.locator('#next-turn')).toHaveAccessibleName('Начать бой');
    await expect(page.locator('#end-combat')).toBeHidden();
    await page.click('#next-turn');
    await expect(page.locator('#next-turn')).toHaveAccessibleName('Следующий ход');
    await expect(list.locator('.active-turn .combat-name')).toHaveText('Бран');
    const turnButtonsFit = tracker => tracker.evaluate(() => {
      const next = document.getElementById('next-turn').getBoundingClientRect();
      const end = document.getElementById('end-combat').getBoundingClientRect();
      const toolbar = document.querySelector('.combat-toolbar').getBoundingClientRect();
      const gap = end.left - next.right;
      return end.width > 0 && Math.abs(next.top - end.top) < 1 && gap >= 0 && gap <= 10 && end.right <= toolbar.right + 1;
    });
    await expect.poll(() => turnButtonsFit(page)).toBe(true);

    await page.click('#screen-settings');
    await page.getByRole('button', { name: 'Белая надежда', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    if (process.env.DM_SCREEN_CAPTURE) await settings.screenshot({ path: path.join(directory, 'settings-light.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(940, 680));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(940);
    await expect.poll(() => turnButtonsFit(page)).toBe(true);
    await page.locator('#open-release-log').click({ trial: true });
    await page.locator('#screen-settings').click({ trial: true });
    const sizes = await page.evaluate(() => ({
      headerFits: document.querySelector('.appbar').scrollWidth <= document.querySelector('.appbar').clientWidth,
      rosterHeight: document.getElementById('combat-list').getBoundingClientRect().height,
      siteLabel: getComputedStyle(document.querySelector('#sheet-content .browser-toolbar > span')).whiteSpace
    }));
    assert.ok(sizes.headerFits, 'header actions remain on screen');
    assert.ok(sizes.rosterHeight >= 64, 'the combat roster keeps a scrollable viewport');
    assert.equal(sizes.siteLabel, 'nowrap');
    await page.click('[data-map-group="measure"]');
    await expect(page.locator('#map-group-measure [data-pixel-icon]')).toHaveCount(4);
    await page.locator('[data-map-tool="cone"]').click({ trial: true });
    if (process.env.DM_SCREEN_CAPTURE) await page.screenshot({ path: path.join(directory, 'workspace-light.png'), animations: 'disabled' });
    const opened = app.waitForEvent('window');
    await page.click('[data-detach="combat"]');
    const tracker = await opened;
    await expect(tracker.locator('#next-turn')).toHaveAccessibleName('Следующий ход');
    await app.evaluate(({ BrowserWindow }) => {
      const owner = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('?panel=combat'));
      owner.setSize(360, 480);
    });
    await expect.poll(() => turnButtonsFit(tracker)).toBe(true);
    await tracker.click('#open-combat-view');
    await tracker.selectOption('#combat-density', 'large');
    await expect(tracker.locator('#combat-list')).toHaveAttribute('data-roster-density', 'large');
    await expect.poll(() => page.evaluate(async () => (await dm.init()).desktop.combatDensity)).toBe('large');
    assert.deepEqual(errors, []);
    console.log('PASS: offline release history, both welcome illustrations, combat labels and draft preservation, and narrow light workspace.');
    if (process.env.DM_SCREEN_CAPTURE) console.log(directory);
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
