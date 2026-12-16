const { _electron: electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const library = require('../ui/battlemaps.js');

async function main() {
  const root = path.resolve(__dirname, '..');
  const data = path.join(root, 'test-results', 'battlemaps-' + Date.now());
  const env = { ...process.env, DM_SCREEN_DATA: data, DM_SCREEN_TEST: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = env.DM_SCREEN_EXECUTABLE;
  const app = await electron.launch({ executablePath: exe || require('electron'), args: exe ? [] : [root], env });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.setContentSize(1200, 820);
      w.showInactive();
    });
    await expect(page.locator('#version')).toHaveText('v' + require('../package.json').version);
    const ready = width => page.waitForFunction(w => innerWidth === w && document.querySelector('#battlemap-library'), width);
    await ready(1200);
    const modal = page.locator('#battlemap-library');
    await page.click('[data-map-group=scene]');
    await page.click('#open-battlemaps');
    await expect(modal).toBeVisible();
    const original = await page.evaluate(async () => (await dm.init()).state.activeMapId);
    await expect(modal.locator('[data-battlemap]')).toHaveCount(100);
    await expect.poll(() => page.locator('#bm-preview img').evaluate(img => img.naturalWidth)).toBe(2048);
    await modal.screenshot({ path: path.join(data, 'library.png') });
    await page.selectOption('#bm-category', 'space');
    await expect(modal.locator('[data-battlemap]')).toHaveCount(10);
    await page.fill('#bm-search', 'несуществующая');
    await expect(page.locator('#bm-create')).toBeDisabled();
    await page.fill('#bm-search', 'ЛАБОРАТОРИЯ');
    await expect(modal.locator('[data-battlemap]')).toHaveCount(1);
    await page.selectOption('#bm-category', 'woods');
    await page.click('[data-battlemap="woods-2"]');
    await expect(page.locator('#bm-walls')).toBeHidden();
    await page.check('#bm-fog');
    await page.click('#bm-create');
    await expect(modal).not.toBeVisible();
    const state = await page.evaluate(async () => (await dm.init()).state);
    assert.notEqual(state.activeMapId, original);
    assert.equal(state.fog.enabled, true);
    assert.equal(state.map.grid, 64);
    assert.deepEqual(fs.readFileSync(path.join(data, 'assets', state.map.image)),
      fs.readFileSync(path.join(root, 'ui', library.get('woods-2').image)));
    await expect(page.locator('#map-select option:checked')).toHaveText('Круг друидов');
    await expect.poll(() => page.locator('#map-image').evaluate(img => img.naturalWidth)).toBe(2048);
    await page.selectOption('#map-select', original);
    await expect(page.locator('#map-select')).toHaveValue(original);
    const invalid = await page.evaluate(() => dm.dispatch('map:battlemap', { id: 'missing' }));
    assert.equal(invalid.ok, false);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(940, 640));
    await ready(940);
    await page.click('[data-map-group=scene]');
    await page.click('#open-battlemaps');
    await expect(modal).toBeVisible();
    await expect(modal.locator('#bm-create')).toBeInViewport();
    await modal.screenshot({ path: path.join(data, 'small.png') });
    await page.selectOption('#bm-category', 'keep');
    await page.click('[data-battlemap="keep-1"]');
    await expect(page.locator('#bm-walls')).toBeChecked();
    await page.click('#bm-create');
    await expect(modal).not.toBeVisible();
    assert.ok(await page.evaluate(async () => (await dm.init()).state.terrain.some(item => item.kind === 'wall')));
    const answer = await page.evaluate(() => dm.dispatch('map:battlemap', { id: 'keep-1', walls: false }));
    assert.equal(answer.ok, true);
    assert.equal(await page.evaluate(async () => (await dm.init()).state.terrain.length), 0);
    console.log('PASS: library, filters, preview, fog, map switching, restricted imports and compact layout.', data);
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
