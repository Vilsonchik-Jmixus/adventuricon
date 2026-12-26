const { _electron, expect } = require('playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { version } = require('../package.json');

async function checkTokenShortcuts(page, dispatch) {
  const { combatants } = await dispatch('combatant:add', { name: 'Проводник', role: 'player', maxHp: 10 });
  const id = combatants[0].id;
  await dispatch('token:add', { id, col: 3, row: 3 });
  await page.click('#fit-map');
  const token = page.locator('#map-tokens [data-token]');
  const tools = page.locator('#token-tools-inline');
  await page.locator('#map-viewport').focus();
  await token.hover();
  await expect(tools).toBeHidden();
  await page.keyboard.press('Space');
  await expect(tools).toBeVisible();
  await expect(token).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tools).toBeHidden();
  await dispatch('combatant:hp', { id, expression: '7' });
  await expect(tools).toBeHidden();
  await token.dispatchEvent('auxclick', { button: 3, pointerType: 'mouse' });
  await expect(tools).toBeVisible();
  await token.dispatchEvent('auxclick', { button: 4, pointerType: 'mouse' });
  await expect(tools).toBeHidden();
  await page.keyboard.press('Space');
  await tools.getByRole('button', { name: 'Изменить здоровье' }).click();
  const name = page.locator('#combatant-form [name=name]');
  await expect(name).toBeVisible();
  await name.fill('Новый');
  await name.press('End');
  await name.press('Space');
  await name.press('x');
  await expect(name).toHaveValue('Новый x');
  await page.keyboard.press('Escape');
  await expect(name).toBeHidden();
  await token.focus();
  await page.keyboard.press('Escape');
  await expect(tools).toBeHidden();
}

async function checkTables(page, dispatch) {
  const makeTable = (title, first, second) => dispatch('table:save', {
    title, dice: 8, rows: [{ content: first }, { content: second }],
  });
  const alpha = (await makeTable('Находки', 'Ключ', 'Монета')).customTables[0].id;
  const beta = (await makeTable('Слухи', 'В открытой башне', 'На переправе')).customTables[1].id;
  await page.click('#open-random-tables');
  await page.selectOption('#table-pack', 'all');
  await page.locator(`[data-select-random-table="${alpha}"]`).click();
  await page.check('#table-no-repeat');
  await page.evaluate(() => { Math.random = () => 0; });
  const result = page.locator('#table-result-text');
  await page.click('#table-roll');
  await expect(result).toHaveText('Ключ');
  await dispatch('battle:create', { title: 'В дозоре' });
  await expect(result).toBeVisible();
  await dispatch('table:save', { id: beta, title: 'Слухи у реки', dice: 8, rows: [{ content: 'Туман у реки' }] });
  await expect(result).toHaveText('Ключ');
  await page.click('#table-roll');
  await expect(result).toHaveText('Монета');
  await page.click('#table-edit');
  await page.fill('#table-editor-form [name=title]', 'Находки в подземелье');
  await page.locator('#table-editor-form button[type=submit]').click();
  await expect(page.locator('#table-title')).toHaveText('Находки в подземелье');
  const order = await page.locator('#table-options [data-select-random-table]').evaluateAll(items =>
    items.map(item => item.dataset.selectRandomTable));
  assert.deepEqual(order.slice(-2), [alpha, beta]);
}

async function checkSceneQueue(app, page, dispatch) {
  const state = await page.evaluate(async () => (await dm.init()).state);
  const battle = state.activeBattleId;
  const originalBattle = state.battleChoices[0].id;
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, path.resolve('ui/assets/icon.png'));
  const { asset } = await page.evaluate(() => dm.importFile('image'));
  assert.ok(asset);
  const { combatants } = await dispatch('combatant:add', { name: 'Дозорный', image: asset });
  const portrait = combatants[0].id;
  const { gallery } = await dispatch('gallery:add', { title: 'Старая афиша', image: asset });
  const illustration = gallery[0].id;
  await dispatch('battle:select', { id: originalBattle });
  await page.click('#open-session-scenes');
  await page.click('#new-session-scene');
  const form = page.locator('#session-scene-form'), source = page.locator('#scene-show-source');
  await form.locator('[name=title]').fill('Ночная вахта');
  await form.locator('[name=battleId]').selectOption(battle);
  await expect(source.locator(`option[value="portrait:${portrait}"]`)).toHaveCount(1);
  await source.selectOption('gallery:' + illustration);
  await page.click('#scene-show-add');
  await source.selectOption('portrait:' + portrait);
  await page.click('#scene-show-add');
  await page.locator('#scene-show-queue input').last().fill('У башни');
  await form.locator('button[type=submit]').click();
  await page.getByRole('button', { name: 'Ночная вахта', exact: true }).click();
  await page.click('#open-scene-presentation');
  await expect(page.locator('#next-show-name')).toHaveText('Старая афиша');
  await dispatch('gallery:remove', { id: illustration });
  await dispatch('battle:select', { id: originalBattle });
  await expect(page.locator('#next-show-name')).toHaveText('Дозорный');
  await expect(page.locator('#next-show-image')).toBeVisible();
  const opening = app.waitForEvent('window');
  await page.click('#present-next-scene-image');
  const player = await opening;
  await expect(player.locator('#player-scene-caption')).toHaveText('У башни');
  await expect(page.locator('#active-show-step')).toHaveText('2 / 2');
  await page.click('#restart-scene-show');
  await expect(page.locator('#active-show-step')).toHaveText('0 / 1');
  await expect(page.locator('#next-show-name')).toHaveText('Дозорный');
  assert.equal((await player.evaluate(() => dm.init())).state.battlePortraits, undefined);
}

async function main() {
  const env = { ...process.env, DM_SCREEN_TEST: '1', DM_SCREEN_DATA: path.resolve('test-results', 'adventuricon-1100-' + Date.now()) };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({ executablePath: executablePath || require('electron'),
    args: executablePath ? [] : [path.resolve('.')], env });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await expect(page.locator('#version')).toHaveText('v' + version);
    const dispatch = (type, payload) => page.evaluate(async ([type, payload]) => {
      const result = await dm.dispatch(type, payload);
      if (!result.ok) throw new Error(result.error);
      return (await dm.init()).state;
    }, [type, payload]);
    await checkTokenShortcuts(page, dispatch);
    await checkTables(page, dispatch);
    await checkSceneQueue(app, page, dispatch);
    assert.deepEqual(errors, []);
    console.log('PASS: token shortcuts, stable random tables, scene portraits, and skipping a removed image.');
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
