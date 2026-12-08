const assert = require('node:assert/strict');
const path = require('node:path');
const { _electron, expect } = require('playwright/test');

async function main() {
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_DATA: path.resolve('test-results', 'player-link-' + Date.now()) };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({ executablePath: executablePath || require('electron'), args: executablePath ? [] : [path.resolve('.')], env });
  try {
    const master = await app.firstWindow();
    await master.click('#player-settings');
    const opened = app.waitForEvent('window');
    await master.click('#lan-start');
    const surface = await opened;
    await expect(master.locator('#lan-qr')).toHaveAttribute('src', /^data:image\/gif/);
    const link = new URL(await master.locator('#lan-url').inputValue());
    const frame = new URL('/frame', link);
    assert.equal((await fetch(frame)).status, 401);
    assert.equal((await fetch(new URL('/assets/not-shared.png', link))).status, 404);
    const cameraOpened = app.waitForEvent('window');
    await app.evaluate(async ({ BrowserWindow }, url) => {
      const client = new BrowserWindow({ width: 402, height: 760, webPreferences: { backgroundThrottling: false } });
      client.showInactive();
      await client.loadURL(url);
    }, link.href);
    const browser = await cameraOpened;
    const image = browser.locator('img');
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
    const authorization = 'Bearer ' + link.hash.slice(1);
    const initialFrame = await fetch(frame, { headers: { authorization } });
    assert.equal(initialFrame.status, 200);
    assert.equal(initialFrame.headers.get('content-type'), 'image/jpeg');
    const high = await initialFrame.arrayBuffer();
    const lowFrame = await fetch(frame, { headers: { authorization, 'x-screen-quality': '0' } });
    assert.equal(lowFrame.status, 200);
    assert.notEqual(lowFrame.headers.get('etag'), initialFrame.headers.get('etag'));
    assert.ok((await lowFrame.arrayBuffer()).byteLength < high.byteLength);
    let etag = initialFrame.headers.get('etag');
    await expect.poll(async () => {
      const response = await fetch(frame, { headers: { authorization, 'if-none-match': etag } });
      await response.arrayBuffer();
      etag = response.headers.get('etag') || etag;
      return response.status;
    }).toBe(304);
    await master.locator('#player-dialog [data-close-dialog]').click();
    const dispatch = (type, payload) => master.evaluate(async ([type, payload]) => {
      const result = await dm.dispatch(type, payload);
      if (!result.ok) throw Error(result.error);
      return (await dm.init()).state;
    }, [type, payload]);
    const hero = (await dispatch('combatant:add', { name: 'Мира', role: 'player' })).combatants[0];
    await dispatch('token:add', { id: hero.id, col: 2, row: 2 });
    await dispatch('token:visibility', { id: hero.id, hidden: false });
    const enemy = (await dispatch('combatant:add', { name: 'Скрытый враг' })).combatants.find(actor => actor.id !== hero.id);
    await dispatch('token:add', { id: enemy.id, col: 3, row: 3 });
    await dispatch('token:visibility', { id: enemy.id, hidden: true });
    await dispatch('fog:enabled', { enabled: true });
    await dispatch('combat:next');
    await expect(surface.locator('#map-fog')).toBeVisible();
    await expect(surface.locator('.token-name')).toHaveText('Мира');
    await expect(surface.locator('#map-turn-order')).toContainText('Мира');
    await expect(surface.locator('#map-turn-order')).not.toContainText('Скрытый враг');
    await dispatch('token:visibility', { id: enemy.id, hidden: false });
    await expect(surface.locator('.token-name')).toHaveText(['Мира', 'Скрытый враг']);
    await expect(surface.locator('.token-health-crystal')).toHaveCount(1);
    await dispatch('token:visibility', { id: enemy.id, hidden: true });
    const originalNamesFrame = await image.getAttribute('src');
    await dispatch('token:settings', { id: hero.id, nameText: 'Капитан Мира', nameSize: 20, nameColor: 'rainbow' });
    const name = surface.locator('.token-name');
    await expect(name).toHaveText('Капитан Мира');
    await expect(name).toHaveAttribute('data-name-paint', 'rainbow');
    await expect(name).toHaveCSS('font-size', '20px');
    await expect(image).not.toHaveAttribute('src', originalNamesFrame);
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, path.resolve('ui/assets/icon.png'));
    const asset = (await master.evaluate(() => dm.importFile('image'))).asset;
    const gallery = (await dispatch('gallery:add', { title: 'Иллюстрация', image: asset })).gallery[0];
    const mapFrame = await image.getAttribute('src');
    await master.evaluate(id => dm.showPlayers('gallery', id), gallery.id);
    await expect(surface.locator('#presented-image')).toBeVisible();
    await expect(surface.locator('#map-turn-order')).toBeVisible();
    await expect(image).not.toHaveAttribute('src', mapFrame);
    const galleryFrame = await image.getAttribute('src');
    assert.equal((await master.evaluate(() => dm.showPlayers('location', 'doomer-yard', 'Двор пятиэтажек'))).ok, true);
    await expect(surface.locator('#player-scene-caption')).toHaveText('Двор пятиэтажек');
    await expect(surface.locator('#presented-image')).toHaveAttribute('src', /\/locations\/doomer-yard\.webp$/);
    await expect.poll(() => surface.locator('#presented-image').evaluate(img => img.naturalWidth)).toBeGreaterThan(900);
    await expect(image).not.toHaveAttribute('src', galleryFrame);
    await master.click('#player-settings');
    const first = await image.getAttribute('src');
    await master.check('#toggle-player-blackout');
    await expect(surface.locator('#player-blackout')).toBeVisible();
    await expect(image).not.toHaveAttribute('src', first);
    await master.uncheck('#toggle-player-blackout');
    await expect(surface.locator('#player-blackout')).toBeHidden();
    await master.click('#lan-copy');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), link.href);
    await master.click('#lan-stop');
    await expect(browser.getByRole('status')).toBeVisible();
    assert.equal(await fetch(frame).catch(() => null), null);
  } finally {
    await app.close();
  }
  console.log('PASS: player link, QR, authorized browser frames, imported and built-in artwork, blackout, copy and stop.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
