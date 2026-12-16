const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const data = path.join(root, 'test-results', 'map-audio-' + Date.now());
const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const fire = path.join(root, 'ui', 'assets', 'map-sounds', 'fire.mp3');

async function main() {
  const exe = env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({ executablePath: exe || require('electron'), args: exe ? [] : [root], env });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const currentOf = panel => panel.evaluate(async () => (await dm.init()).state);
    const current = () => currentOf(page);
    const change = async (type, payload) => {
      const result = await page.evaluate(([type, payload]) => dm.dispatch(type, payload), [type, payload]);
      assert.equal(result.ok, true, result.error);
      return current();
    };
    await expect(page.locator('#version')).toHaveText('v' + require('../package.json').version);
    await page.evaluate(() => {
      const Native = window.Audio;
      window.recent = [];
      window.Audio = class extends Native {
        constructor(url) {
          super(url);
          this.muted = true;
          window.recent.push(this);
        }
      };
    });
    const playing = () => page.evaluate(() => recent.filter(audio => !audio.paused && audio.currentTime > 0).length);
    const pos = (x, y) => page.evaluate(({ x, y }) => {
      const world = document.getElementById('map-world');
      const frame = world.parentElement.getBoundingClientRect();
      const pt = new DOMPoint(x, y).matrixTransform(new DOMMatrix(getComputedStyle(world).transform));
      return { x: frame.x + pt.x, y: frame.y + pt.y };
    }, { x, y });
    async function drag(x1, y1, x2, y2) {
      const a = await pos(x1, y1), b = await pos(x2, y2);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 6 });
      await page.mouse.up();
    }

    await page.click('[data-map-group="draw"]');
    await page.click('#edit-terrain');
    await page.click('[data-terrain-tool="sound"]');
    await drag(160, 160, 345, 160);
    await expect(page.locator('#map-sound-dialog')).toBeVisible();
    await expect(page.locator('#map-sound-source')).toHaveValue('fire');
    await expect(page.locator('#map-sound-trigger')).toHaveValue('auto');
    await page.locator('#map-sound-dialog').screenshot({ path: path.join(data, 'setup.png') });
    await page.click('#map-sound-listen');
    await expect.poll(playing).toBe(1);
    await page.click('#map-sound-submit');
    const marker = page.locator('[data-map-sound]');
    await expect(marker).toHaveCount(1);
    await expect.poll(playing).toBe(0);
    const first = (await current()).terrain[0];
    assert.ok(Math.abs(first.radius - 185) < 3);
    await marker.click();
    await expect.poll(playing).toBe(1);
    await marker.click();
    await expect.poll(playing).toBe(0);
    await drag(160, 160, 440, 160);
    await expect.poll(async () => Math.round((await current()).terrain[0].radius)).toBeGreaterThan(275);
    await page.screenshot({ path: path.join(data, 'editor.png') });
    await page.click('#close-terrain');
    await marker.click();
    await expect.poll(playing).toBe(1);
    await marker.click();
    await expect.poll(playing).toBe(0);
    await marker.click({ button: 'right' });
    await page.fill('#map-sound-name', 'Музыка у ворот');
    await page.fill('#map-sound-radius', '220');
    await page.click('#map-sound-submit');
    await expect(marker).toHaveAttribute('title', /Музыка у ворот/);
    const actor = (await change('combatant:add', { name: 'Руна', role: 'player', hp: 10 })).combatants[0].id;
    await change('token:add', { id: actor, col: 7, row: 2 });
    await change('token:visibility', { id: actor, hidden: false });
    await change('token:move', { id: actor, col: 4, row: 2 });
    await expect.poll(playing).toBe(1);
    await expect.poll(() => page.evaluate(() => recent.at(-1).volume)).toBeLessThan(0.4);
    const door = (await change('terrain:add', { kind: 'door', a: { x: 226, y: 0 }, b: { x: 226, y: 400 } })).terrain.at(-1).id;
    await expect.poll(playing).toBe(0);
    await change('terrain:door', { id: door });
    await expect.poll(playing).toBe(1);
    await change('token:visibility', { id: actor, hidden: true });
    await expect.poll(playing).toBe(0);
    await change('token:visibility', { id: actor, hidden: false });
    await expect.poll(playing).toBe(1);
    const pending = app.waitForEvent('window');
    await page.click('[data-detach="map"]');
    const players = await pending;
    await expect(players.locator('.token')).toHaveCount(1);
    await expect(players.locator('[data-map-sound]')).toHaveCount(0);
    assert.equal((await currentOf(players)).terrain.some(x => x.kind === 'sound'), false);
    await marker.click({ button: 'right' });
    await page.evaluate(() => {
      const file = document.createElement('input');
      file.type = 'file';
      file.id = 'paste-fixture';
      document.body.append(file);
    });
    await page.setInputFiles('#paste-fixture', fire);
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(document.querySelector('#paste-fixture').files[0]);
      document.getElementById('map-sound-url').dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true, cancelable: true, clipboardData: transfer,
      }));
    });
    await expect(page.locator('#map-sound-progress')).toContainText('MP3 добавлен');
    await page.check('#map-sound-loop');
    await page.click('#map-sound-submit');
    await expect.poll(playing).toBe(0);
    const imported = (await current()).terrain[0];
    assert.match(imported.asset, /\.mp3$/);
    assert.ok(fs.readFileSync(fire).equals(fs.readFileSync(path.join(data, 'assets', imported.asset))));
    await marker.click();
    await expect.poll(playing).toBe(1);
    const original = await page.evaluate(async () => {
      const current = await dm.init();
      return { campaign: current.campaignId, map: current.state.activeMapId };
    });
    await change('map:create', { title: 'Тихая площадь' });
    await expect.poll(playing).toBe(0);
    await expect(marker).toHaveCount(0);
    await change('map:select', { id: original.map });
    await marker.click();
    await expect.poll(playing).toBe(1);
    await marker.click({ button: 'right' });
    await page.evaluate(() => dm.campaign({ action: 'create', name: 'Другая кампания' }));
    await expect(page.locator('#map-sound-dialog')).toBeHidden();
    await expect.poll(playing).toBe(0);
    await expect(marker).toHaveCount(0);
    await page.evaluate(id => dm.campaign({ action: 'select', id }), original.campaign);
    await marker.click({ button: 'right' });
    const paste = text => page.evaluate(text => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', text);
      document.getElementById('map-sound-url').dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true, cancelable: true, clipboardData: transfer,
      }));
    }, text);
    await paste('https://youtube.com/watch?v=bad');
    await expect(page.locator('#map-sound-progress')).toContainText('отдельное видео');
    await expect(page.locator('#map-sound-submit')).toBeEnabled();
    // Route the valid video URLs to a local MP3, without contacting YouTube.
    await app.evaluate(({ ipcMain }, asset) => {
      ipcMain.removeHandler('map-sound-import');
      ipcMain.removeHandler('soundpad-cancel');
      let finish;
      ipcMain.handle('map-sound-import', (_, { url }) => {
        if (url.endsWith('pENDinG_123')) return new Promise(resolve => { finish = resolve; });
        return { ok: true, asset, title: new URL(url).hostname };
      });
      ipcMain.handle('soundpad-cancel', (_, scope) => {
        if (scope === 'map-sound-import' && finish) {
          finish({ canceled: true });
          global.soundCanceled = true;
        }
      });
    }, imported.asset);
    for (const link of ['https://youtube.com/watch?v=abcDEF12345', 'https://youtu.be/abcDEF12345']) {
      await paste(link);
      await expect(page.locator('#map-sound-progress')).toContainText('MP3 добавлен');
      await expect(page.locator('#map-sound-submit')).toBeEnabled();
    }
    await paste('https://youtu.be/pENDinG_123');
    await expect(page.locator('#map-sound-submit')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect.poll(() => app.evaluate(() => global.soundCanceled)).toBe(true);
    await marker.click({ button: 'right' });
    await expect(page.locator('#map-sound-submit')).toBeEnabled();
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    console.log('PASS: spatial sound placement, click, resize, token movement, walls, privacy, MP3 paste and map switch.');
  } finally { await app.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
