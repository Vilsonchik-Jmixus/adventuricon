const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { version } = require('../package.json');

const config = time => path.resolve('test-results', 'rubikon-' + time);
const view = page => page.evaluate(async () => (await dm.init()).state);
async function dispatch(page, type, payload) {
  const reply = await page.evaluate(([type, payload]) => dm.dispatch(type, payload), [type, payload]);
  assert.equal(reply.ok, true, reply.error);
  return view(page);
}
const center = rect => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
const cellOf = (page, id) => view(page).then(state => {
  const token = state.tokens.find(token => token.combatantId === id);
  return token && [token.col, token.row];
});

async function checkWelcome(app, page) {
  await expect(page.locator('#welcome-dialog')).toBeVisible();
  await expect(page.locator('#welcome-window-mode')).toHaveValue('window');
  const fullscreen = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
  assert.equal(await fullscreen(), false);
  await page.selectOption('#welcome-window-mode', 'fullscreen');
  await expect.poll(fullscreen).toBe(true);
  await page.selectOption('#welcome-window-mode', 'window');
  await expect.poll(fullscreen).toBe(false);
  await page.click('#welcome-tutorial');
  await page.click('[data-lesson="map"]');
  await expect(page.locator('#tutorial-step-title')).toHaveText('Выдели группу');
  await expect(page.locator('#tutorial-outline')).toBeVisible();
  await expect(page.locator('#tutorial-arrow')).toBeVisible();
  await page.click('#tutorial-next');
  await expect(page.locator('#tutorial-step-title')).toHaveText('Настрой сетку и подписи');
  await page.click('#tutorial-back');
  await expect(page.locator('#tutorial-step-title')).toHaveText('Выдели группу');
  await page.keyboard.press('Escape');
  await expect(page.locator('#tutorial-card')).toBeHidden();
  await page.click('#screen-settings');
  await expect(page.locator('#hide-new-tokens')).toBeChecked();
  await expect(page.locator('#random-token-frames')).toBeChecked();
  await page.keyboard.press('Escape');
}

async function checkGroup(app, page, directory) {
  let state = await dispatch(page, 'combatant:add', { name: 'Часовой', role: 'enemy', maxHp: 12, hp: 8 });
  const guard = state.combatants[0].id;
  state = await dispatch(page, 'combatant:add', { name: 'Искра', role: 'player', maxHp: 12, hp: 8 });
  const hero = state.combatants[1].id;
  await dispatch(page, 'token:add', { id: guard, col: 1, row: 1 });
  state = await dispatch(page, 'token:add', { id: hero, col: 1, row: 4 });
  assert.ok(state.tokens.every(token => token.hidden && token.tokenFrame));
  assert.notEqual(state.tokens[0].tokenFrame, state.tokens[1].tokenFrame);
  await dispatch(page, 'terrain:add', { kind: 'wall', a: { x: 192, y: 0 }, b: { x: 192, y: 154 } });
  await page.click('#map-settings');
  await page.uncheck('#grid-form [name=visible]');
  await page.check('#grid-form [name=playerGrid]');
  await page.locator('#grid-form [name=color]').fill('#d193cd');
  await page.fill('#grid-form [name=tokenNameSize]', '17');
  await page.locator('#grid-form button[type=submit]').click();
  await expect(page.locator('#map-world > .map-grid')).toHaveCSS('opacity', '0');
  const opening = app.waitForEvent('window');
  await page.click('[data-detach="map"]');
  const players = await opening;
  await expect(players.locator('.token-name')).toHaveCount(0);
  await expect(players.locator('#map-world > .map-grid')).toHaveCSS('opacity', '0.3');
  await expect.poll(() => players.locator('#map-world').evaluate(node => node.style.getPropertyValue('--grid-color'))).toBe('#d193cd');
  await page.click('[data-expand="map"]');
  await page.click('#fit-map');
  const guardNode = page.locator(`[data-token="${guard}"]`), heroNode = page.locator(`[data-token="${hero}"]`);
  const upper = await guardNode.boundingBox(), lower = await heroNode.boundingBox();
  const at = center(lower);
  await page.click('#select-token-group');
  await page.mouse.move(upper.x - 7, upper.y - 7);
  await page.mouse.down();
  await page.mouse.move(lower.x + lower.width + 7, lower.y + lower.height + 7, { steps: 6 });
  await expect(page.locator('#token-selection-box')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.token.selected-token')).toHaveCount(2);
  const tools = page.locator('#token-tools-inline');
  await expect(tools).toBeVisible();
  await tools.locator('[data-token-quick=reveal]').click();
  await expect(players.locator('.token-name')).toHaveText(['Часовой', 'Искра']);
  await expect(players.locator('.token-name').last()).toHaveCSS('font-size', '17px');
  await expect(players.locator('.token-health-crystal')).toHaveCount(1);
  await expect(players.locator(`[data-token="${guard}"] .token-hp`)).toHaveCount(0);
  await expect(players.locator(`[data-token="${hero}"] .token-hp`)).toHaveText('8/12');
  const audienceHero = players.locator(`[data-token="${hero}"]`);
  const previous = await audienceHero.evaluate(node => node.style.left);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + lower.width * 4, at.y, { steps: 8 });
  await expect(page.locator('.token.movement-blocked')).toHaveCount(1);
  await expect.poll(() => audienceHero.evaluate(node => node.style.left)).not.toBe(previous);
  if (process.env.DM_SCREEN_CAPTURE) await page.screenshot({ path: path.join(directory, 'move-group.png') });
  await page.mouse.up();
  await expect.poll(() => cellOf(page, guard)).toEqual([2, 1]);
  await expect.poll(() => cellOf(page, hero)).toEqual([5, 4]);
  await expect(page.locator('.token.selected-token')).toHaveCount(2);
  await tools.locator('[data-token-quick=settings]').click();
  await page.fill('#token-group-form [name=elevation]', '15');
  await page.locator('#token-group-form button[type=submit]').click();
  await expect(players.locator('.token-elevation')).toHaveText(['+15 фут.', '+15 фут.']);
  await tools.locator('[data-token-quick=conditions]').click();
  await page.selectOption('#token-group-form [name=effect]', 'invisible');
  await page.fill('#token-group-form [name=rounds]', '2');
  await page.locator('#token-group-form button[type=submit]').click();
  await expect.poll(async () => (await view(page)).combatants.map(actor => actor.durations?.invisible)).toEqual([2, 2]);
  await tools.locator('[data-token-quick=visibility]').click();
  await expect(players.locator('.token-name')).toHaveCount(0);
  await tools.locator('[data-token-quick=reveal]').click();
  await expect(players.locator('.token-name')).toHaveCount(2);
  await page.locator('#map-viewport').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.token.selected-token')).toHaveCount(0);
  await page.click('[data-expand="map"]');
  await page.click('#screen-settings');
  await page.uncheck('#hide-new-tokens');
  await page.uncheck('#random-token-frames');
  await page.keyboard.press('Escape');
  const other = (await dispatch(page, 'combatant:add', { name: 'Следопыт' })).combatants.at(-1).id;
  await dispatch(page, 'token:add', { id: other, col: 2, row: 4 });
  await expect(players.locator('.token-name')).toContainText(['Часовой', 'Искра', 'Следопыт']);
  assert.equal((await view(page)).tokens.at(-1).tokenFrame, undefined);
}

async function checkNotes(page) {
  await page.click('#show-notes');
  await page.click('#story-add');
  await page.fill('#story-title', 'След у стены');
  await page.fill('#story-body', 'Игроки слышат шаги в коридоре.');
  await page.selectOption('#story-note-color', '#729986');
  await page.selectOption('#story-note-icon', 'pin');
  await page.locator('#story-form button[type=submit]').click();
  const note = page.locator('.story-note').filter({ hasText: 'След у стены' });
  await expect(note.locator('.story-note-title')).toHaveAttribute('data-pixel-icon', 'pin');
  await expect.poll(() => note.evaluate(node => node.style.getPropertyValue('--note-accent'))).toBe('#729986');
  await page.evaluate(() => dm.setTheme('light'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(note.locator('.story-note-title')).toHaveCSS('border-left-color', 'rgb(114, 153, 134)');
  await page.evaluate(() => dm.setTheme('tavern'));
}

function wave() {
  const data = Buffer.alloc(44 + 44100 * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(44100, 24); data.writeUInt32LE(88200, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  return data;
}
async function checkMusic(app, page, directory) {
  const output = path.join(directory, 'Скачанные треки');
  await fs.mkdir(output);
  await app.evaluate(({ dialog }, output) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [output] });
  }, output);
  for (const [mode, bitrate, id] of [['folder', 128, 'aaaaaaaaaaa'], ['copy', 192, 'bbbbbbbbbbb'], ['library', 320, 'ccccccccccc']]) {
    const asset = randomUUID() + '.wav', url = 'https://youtu.be/' + id;
    await fs.writeFile(path.join(directory, 'assets', asset), wave());
    await dispatch(page, 'music:add', { asset, source: url, title: 'Пробный трек ' + bitrate });
    await page.click('#import-youtube');
    await page.fill('#mp3-link', url);
    await page.selectOption('#mp3-form [name=bitrate]', String(bitrate));
    await page.selectOption('#mp3-form [name=musicMode]', mode);
    if (mode === 'folder') {
      await page.click('#mp3-choose-folder');
      await expect(page.locator('#mp3-folder-path')).toHaveText(output);
    }
    await page.click('#mp3-submit');
    await expect(page.locator('#music-status')).toHaveText('MP3 добавлен в папку');
    const track = (await view(page)).music.tracks.find(track => track.source === url);
    assert.equal(track.bitrate, bitrate);
    const internal = path.join(directory, 'assets', track.asset);
    const external = (await fs.readdir(output)).find(name => name.includes(track.asset.slice(0, 8)));
    assert.equal(Boolean(external), mode !== 'library');
    if (mode === 'folder') await assert.rejects(fs.stat(internal), { code: 'ENOENT' });
    else assert.ok((await fs.stat(internal)).size > 10000);
    const bytes = await fs.readFile(external ? path.join(output, external) : internal);
    const rate = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    const header = bytes.findIndex((byte, i) => byte === 0xff && bytes[i + 1] === 0xfb);
    assert.ok(header >= 0);
    assert.equal(rate[bytes[header + 2] >> 4], bitrate);
    await page.locator(`[data-play="${track.id}"]`).click();
    await expect.poll(() => page.locator('#audio').evaluate(audio => audio.duration)).toBeGreaterThan(0);
    await page.click('#stop-music');
  }
}

async function main() {
  const directory = config(Date.now());
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_WELCOME_TEST: '1', DM_SCREEN_DATA: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const launch = () => _electron.launch({ executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env });
  const app = await launch();
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await expect(page.locator('#version')).toHaveText('v' + version);
    await checkWelcome(app, page);
    await checkGroup(app, page, directory);
    await checkNotes(page);
    await checkMusic(app, page, directory);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await page.click('#enter-screen');
    const data = await page.evaluate(() => dm.init());
    assert.equal(data.desktop.hideNewTokens, false);
    assert.equal(data.desktop.randomTokenFrames, false);
    assert.equal(data.desktop.bitrate, 320);
    assert.equal(data.state.story.notes[0].icon, 'pin');
    assert.equal(data.state.story.notes[0].color, '#729986');
    assert.equal(data.state.music.tracks.length, 3);
    const saved = await page.evaluate(async asset => {
      const response = await fetch('dm://app/assets/' + asset, { headers: { Range: 'bytes=0-63' } });
      return [response.status, (await response.arrayBuffer()).byteLength];
    }, data.state.music.tracks.find(track => track.bitrate === 128).asset);
    assert.deepEqual(saved, [206, 64]);
  } finally { await reopened.close(); }
  console.log('PASS: Rubikon startup, tutorial, live group drag, player grid and labels, notes, MP3 quality and both folder modes.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
