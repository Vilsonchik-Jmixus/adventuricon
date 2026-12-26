const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const data = path.join(root, 'test-results', 'check-' + Date.now());
const env = { ...process.env, DM_SCREEN_DATA: data, DM_SCREEN_TEST: '1' };
delete env.ELECTRON_RUN_AS_NODE;
const exe = process.env.DM_SCREEN_EXECUTABLE;
const errors = [];
let app;
async function main() {
  app = await _electron.launch({ executablePath: exe || require('electron'), args: exe ? [] : [root], env });
  const page = await app.firstWindow();
  // The test profile starts hidden. A mapped window gives the Linux compositor a frame for screenshots.
  const master = await app.browserWindow(page);
  await master.evaluate(window => window.showInactive());
  page.setDefaultTimeout(11000);
  const locate = selector => page.locator(selector);
  const click = selector => locate(selector).click();
  const shot = (selector, name) => locate(selector).screenshot({ path: path.join(data, name + '.png') });
  page.on('pageerror', e => errors.push(e.message));
  await expect(locate('#version')).toHaveText('v' + require('../package.json').version);
  const { campaignId, state } = await page.evaluate(() => dm.init());
  const file = randomUUID() + '.webp', sound = randomUUID() + '.wav';
  fs.copyFileSync(path.join(root, 'ui/assets/welcome-cartographer.webp'), path.join(data, 'assets', file));
  fs.copyFileSync(path.join(root, 'ui/assets/welcome-jingle.wav'), path.join(data, 'assets', sound));
  const setup = await page.evaluate(async ({ file, sound, expectedCampaignId }) => {
    const { book } = await dm.adventureBook({ action: 'open', expectedCampaignId });
    const results = [];
    results.push(await dm.adventureBook({ action: 'write', expectedCampaignId, id: book.current,
      title: 'Порог башни', runs: [{ text: 'Тайная дверь', kind: 'map', id: 'gone' }] }));
    for (const title of ['Гавань', 'Снежный лес', 'Корабль']) {
      results.push(await dm.dispatch('gallery:add', { title, image: file }));
    }
    results.push(await dm.dispatch('music:add', { folder: 'Бой', title: 'Огонь', asset: sound }));
    results.push(await dm.dispatch('music:add', { folder: 'Общее', title: 'Шторм', asset: sound }));
    return results;
  }, { file, sound, expectedCampaignId: campaignId });
  assert.ok(setup.every(item => item.ok));
  await click('#open-campaigns');
  await click('#open-campaign-check');
  await expect(locate('#campaign-check-list > div')).toHaveCount(1);
  await expect(locate('#campaign-check-list')).toContainText('Тайная дверь');
  await shot('#campaign-check-dialog', 'bad-link');
  await click('#campaign-check-list button');
  await expect(locate('#ab-page-title')).toHaveValue('Порог башни');
  await click('#ab-editor a.ab-broken');
  await click('#ab-relink');
  await click('.ab-targets button');
  await expect(locate('#ab-editor a')).toHaveAttribute('data-id', state.activeMapId);
  await expect(locate('#ab-editor a')).toHaveText('Тайная дверь');
  await click('#ab-close');
  await click('#open-campaigns');
  await click('#open-campaign-check');
  await expect(locate('#campaign-check-status')).toContainText('не найдено');
  await shot('#campaign-check-dialog', 'ready');
  // Drop only the temporary test file. The same image is used by three
  // gallery tiles and one file picker action must fix all of them.
  fs.unlinkSync(path.join(data, 'assets', file));
  await click('#campaign-check-refresh');
  const repair = locate('#campaign-check-list button:has-text("Найти файл")');
  await expect(repair).toHaveCount(3);
  await shot('#campaign-check-dialog', 'repair');
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true }); });
  await repair.first().click();
  await expect(locate('#campaign-check-status')).toContainText('Замечания · 3');
  await app.evaluate(({ dialog }, location) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [location] });
  }, path.join(root, 'ui/assets/welcome-cartographer.webp'));
  await repair.first().click();
  await expect(locate('#campaign-check-status')).toContainText('не найдено');
  const repaired = (await page.evaluate(() => dm.init())).state.gallery;
  assert.equal(new Set(repaired.map(entry => entry.image)).size, 1);
  assert.notEqual(repaired[0].image, file);
  assert.ok(fs.statSync(path.join(data, 'assets', repaired[0].image)).size > 0);
  const stale = await page.evaluate(({ id, expectedCampaignId }) => dm.campaign({
    action: 'repair-media', id, uses: 3, expectedCampaignId
  }), { id: repaired[0].image, expectedCampaignId: campaignId });
  assert.match(stale.error, /уже доступен/);
  await click('#campaign-check-dialog [data-close-dialog]');
  await click('#campaign-dialog [data-close-dialog]');
  const check = await page.evaluate(() => dm.init());
  assert.equal(check.state.activeMapId, state.activeMapId);
  assert.equal(check.state.music.playing, false);
  assert.equal(check.presentation, null);
  await click('#toggle-track-search');
  await locate('#track-search').fill('огонь');
  await expect(locate('#track-list .track')).toHaveCount(1);
  await expect(locate('#track-list select')).toHaveValue('Бой');
  await click('#track-list .track-rename');
  await locate('#text-dialog-input').fill('Огонь маяка');
  await click('#text-dialog-submit');
  await expect(locate('.track-title')).toHaveText('Огонь маяка');
  await click('#track-list .track-delete');
  await page.keyboard.press('Escape');
  await expect(locate('#confirm-dialog')).toBeHidden();
  await expect(locate('#track-list .track')).toHaveCount(1);
  await click('#toggle-track-search');
  await expect(locate('.track-title')).toHaveText('Шторм');
  await click('#show-gallery');
  await page.evaluate(() => { window.savedTile = document.querySelector('#gallery-list button'); });
  await locate('#gallery-list button').last().click();
  assert.ok(await page.evaluate(() => window.savedTile === document.querySelector('#gallery-list button')));
  await click('#toggle-gallery-search');
  await locate('#gallery-search').fill('лес');
  await expect(locate('#gallery-list .gallery-tile')).toHaveCount(1);
  await expect(locate('#gallery-title')).toHaveText('Снежный лес');
  await locate('#gallery-search').fill('другой мир');
  await expect(locate('#gallery-no-matches')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(locate('#gallery-search')).toBeHidden();
  await expect(locate('#gallery-list .gallery-tile')).toHaveCount(3);
  await click('#remove-gallery');
  await click('#confirm-action');
  await expect(locate('#gallery-list .gallery-tile')).toHaveCount(2);
  assert.deepEqual(errors, []);
  console.log('PASS: campaign check, link repair, music and gallery filters, rename, cancellation and removal.', data);
}
main().catch(async error => {
  console.error(error, errors, data);
  await app?.windows()[0]?.screenshot({ path: path.join(data, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
}).finally(async () => { await app?.close(); });
