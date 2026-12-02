const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Locations } = require('../ui/locations.js');

async function main() {
  const directory = path.resolve('test-results', 'locations-' + Date.now());
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_DATA: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const launch = () => _electron.launch({
    executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env,
  });
  let app = await launch();
  try {
    let master = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.setSize(940, 680);
      window.webContents.setZoomFactor(1.25);
    });
    const errors = [];
    master.on('pageerror', error => errors.push(error.message));
    await expect(master.locator('#location-list img')).toHaveCount(0);
    await master.click('#show-gallery');
    await expect(master.locator('#gallery-imported')).toBeVisible();
    await master.click('#gallery-show-locations');
    await expect(master.locator('#gallery-show-locations')).toHaveAttribute('aria-pressed', 'true');
    await expect(master.locator('#gallery-imported')).toBeHidden();
    const category = master.locator('#location-category');
    const tiles = master.locator('#location-list [data-location-id]');
    await expect(category.locator('option')).toHaveCount(5);
    for (const group of Locations.groups) {
      await category.selectOption(group.id);
      await expect(tiles).toHaveCount(group.id === 'fantasy' ? 12 : 10);
      const failures = await master.evaluate(async group => {
        const sources = [...new Set(group.scenes.flatMap(({ image, thumbnail }) => [image, thumbnail]))];
        const decoded = await Promise.all(sources.map(async src => {
          const image = new Image();
          image.src = src;
          try { await image.decode(); return image.naturalWidth >= 256 ? null : src; }
          catch { return src; }
        }));
        return decoded.filter(Boolean);
      }, group);
      assert.deepEqual(failures, [], `Every artwork and thumbnail in ${group.title} decodes`);
    }

    await category.selectOption('modern');
    await master.locator('[data-location-id="museum-hall"]').click();
    await expect(master.locator('#location-title')).toHaveText('Зал музея');
    const layout = await master.evaluate(() => {
      const { bottom: toolbarBottom } = document.querySelector('.gallery-bar').getBoundingClientRect();
      const content = document.getElementById('gallery-scroll');
      return { scrolled: content.scrollTop > 0, separated: toolbarBottom <= content.getBoundingClientRect().top };
    });
    assert.deepEqual(layout, { scrolled: true, separated: true }, 'The toolbar stays above the thumbnails when scrolled');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
    await master.locator('[data-location-id="city-metro"]').click();
    await expect(master.locator('#location-title')).toHaveText('Станция метро');
    await expect(master.locator('[data-location-id="city-metro"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => master.locator('#location-image').evaluate(img => img.naturalWidth)).toBeGreaterThan(900);
    if (process.env.DM_SCREEN_CAPTURE) {
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].setSize(1420, 900);
        BrowserWindow.getAllWindows()[0].showInactive();
      });
      await master.locator('#gallery-scroll').evaluate(gallery => { gallery.scrollTop = 0; });
      await master.locator('[data-panel="characters"]').screenshot({ path: path.join(directory, 'gallery.png'), animations: 'disabled' });
    }

    await master.click('#enlarge-location');
    await expect(master.locator('#image-dialog-title')).toHaveText('Станция метро');
    const opening = app.waitForEvent('window');
    await master.click('#present-preview');
    const player = await opening;
    await expect(player.locator('#player-art')).toBeVisible();
    await expect(player.locator('#presented-image')).toHaveAttribute('src', /\/locations\/city-metro\.webp$/);
    await expect.poll(() => player.locator('#presented-image').evaluate(img => img.naturalWidth)).toBeGreaterThan(900);
    await expect(master.locator('#image-dialog')).toBeHidden();
    await expect(master.locator('#present-location')).toBeDisabled();
    await expect(master.locator('#gallery-recent .gallery-tile').first()).toHaveText('Станция метро');
    await master.click('#return-map');
    await expect(player.locator('#player-art')).toBeHidden();
    await expect(master.locator('#present-location')).toBeEnabled();

    await master.click('#welcome-location');
    await expect(master.locator('#welcome-location')).toHaveText('Выбрана для заставки');
    await master.click('#screen-settings');
    await expect(master.locator('#welcome-illustration')).toHaveValue('city-metro');
    await master.check('[data-screen-option="motion"]');
    await master.click('#preview-welcome');
    await expect(master.locator('#welcome-art-image')).toHaveAttribute('src', 'assets/locations/city-metro.webp');
    assert.deepEqual(errors, []);

    await app.close();
    app = await launch();
    master = await app.firstWindow();
    await master.click('#screen-settings');
    await expect(master.locator('#welcome-illustration')).toHaveValue('city-metro');
    await expect(master.locator('[data-screen-option="motion"]')).toBeChecked();
  } finally { await app.close(); }
  console.log('PASS: 52 offline locations, category thumbnails, full-size preview, player display and persistent welcome choice.');
  if (process.env.DM_SCREEN_CAPTURE) console.log(directory);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
