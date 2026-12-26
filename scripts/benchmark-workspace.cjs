// node scripts/benchmark-workspace.cjs
// Set DM_SCREEN_EXECUTABLE for a packaged build. Always uses synthetic data.
const { _electron } = require('playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { initialState } = require('../electron/model.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'test-results');
fs.mkdirSync(output, { recursive: true });
const folder = fs.mkdtempSync(path.join(output, 'workspace-benchmark-'));
const env = { ...process.env, DM_SCREEN_DATA: folder, DM_SCREEN_TEST: '1' };
delete env.ELECTRON_RUN_AS_NODE;

function fixture() {
  const state = initialState();
  state.battles = Array.from({ length: 100 }, (_, battle) => ({
    ...state.battles[0], id: 'battle-' + battle, title: 'Север ' + battle,
    combatants: Array.from({ length: 60 }, (_, i) => ({
      id: 'actor-' + battle + '-' + i, name: 'Стражник ' + i,
      role: i < 4 ? 'player' : 'enemy', hp: 30, maxHp: 30, initiative: i, conditions: [], exhaustion: 0, tokenSize: 1
    }))
  }));
  const current = state.battles.at(-1);
  state.activeBattleId = current.id;
  state.boards[0].tokens = current.combatants.map(({ id }, i) => ({
    combatantId: id, col: i % 10, row: Math.floor(i / 10)
  }));
  state.boards[0].fog.enabled = true;
  state.story.notes = Array.from({ length: 800 }, (_, i) => ({
    id: 'note-' + i, title: 'Заметка ' + i, body: 'Облачная погода у стен форта, высокие сосны. '.repeat(30),
    x: 400 * (i % 20), y: 600 * Math.floor(i / 20)
  }));
  fs.writeFileSync(path.join(folder, 'campaign.json'), JSON.stringify(state));
  return current.combatants.map(actor => actor.id);
}

async function run() {
  const ids = fixture();
  const packed = process.env.DM_SCREEN_EXECUTABLE;
  const app = await _electron.launch({
    executablePath: packed || require('electron'),
    args: packed ? [] : [root], env
  });
  try {
    const master = await app.firstWindow();
    await master.locator('[data-detach=map]').waitFor();
    const waiting = app.waitForEvent('window');
    await master.click('[data-detach=map]');
    const player = await waiting;
    await player.waitForFunction(() => document.getElementById('version')?.textContent?.startsWith('v'));
    // Includes dispatch, model work, IPC and the renderer's synchronous
    // state handler. Excludes GPU painting, disk flushes and initial loading.
    const timings = await master.evaluate(async ids => {
      const result = {};
      let notify;
      const unsubscribe = dm.onState(message => {
        if (notify && message.state.revision) {
          const resolve = notify;
          notify = null;
          resolve(message);
        }
      });
      const median = samples => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
      for (const [type, action, iterations] of [
        ['token:move', i => ({ id: ids[1], col: 1 + i % 2, row: 8 }), 52],
        ['combatant:hp', i => ({ id: ids[0], expression: i % 2 ? '+1' : '-1' }), 52],
        ['story:move', i => ({ id: 'note-450', x: 10 + i, y: 9 }), 23]
      ]) {
        const times = [], lengths = [];
        for (let i = 0; i < iterations; i++) {
          const start = performance.now();
          const response = new Promise(resolve => { notify = resolve; });
          const reply = await dm.dispatch(type, action(i));
          if (!reply.ok) throw new Error(reply.error);
          const message = await response;
          if (i >= 5) {
            times.push(performance.now() - start);
            lengths.push(JSON.stringify(message).length);
          }
        }
        result[type] = { medianMs: Number(median(times).toFixed(2)), medianJsonCharacters: median(lengths) };
      }
      unsubscribe();
      return result;
    }, ids);
    // Timings are meaningful only if both windows caught up with all edits.
    await master.waitForFunction(([hero, token]) => state.tokens.find(t => t.combatantId === token)?.col === 2 &&
      state.story.notes.find(n => n.id === 'note-450')?.x === 32 &&
      state.combatants.find(a => a.id === hero)?.hp === 30, ids);
    await player.waitForFunction(([hero, token]) => state.tokens.find(t => t.combatantId === token)?.col === 2 &&
      state.mapCombatants.find(a => a.id === hero)?.hp === 30, ids);
    console.log(await master.locator('#version').textContent(), '100 battles, 6000 actors, 60 tokens, 800 notes');
    console.table(timings);
  } finally { await app.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
