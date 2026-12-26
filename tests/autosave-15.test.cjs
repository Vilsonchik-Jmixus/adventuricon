const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createCampaignWriter } = require('../electron/campaign-writer.cjs');

async function destination(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'adv-save-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'campaign.json');
  await fs.writeFile(file, JSON.stringify({ revision: 1 }));
  return file;
}
const load = async file => JSON.parse(await fs.readFile(file, 'utf8'));

test('a brief sharing violation cannot lose a new edit queued during autosave', async t => {
  const file = await destination(t);
  const writer = createCampaignWriter(assert.fail);
  const rename = fs.rename;
  let calls = 0;
  t.mock.method(fs, 'rename', async (temp, target) => {
    if (target === file && ++calls <= 2) {
      assert.equal((await load(target)).revision, 1);
      assert.equal((await load(temp)).revision, 2);
      writer.save(file, { revision: 3 });
      throw Object.assign(new Error('busy'), { code: calls === 1 ? 'EBUSY' : 'EPERM' });
    }
    await rename(temp, target);
  });
  writer.save(file, { revision: 2 });
  await writer.flush();
  assert.equal(calls, 4);
  assert.equal((await load(file)).revision, 3);
  await writer.flush();
});

test('a failed save leaves the good file intact and permits an explicit retry', async t => {
  const file = await destination(t);
  const writer = createCampaignWriter(assert.fail);
  const fail = t.mock.method(fs, 'rename', async () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); });
  writer.save(file, { revision: 2 });
  await assert.rejects(writer.flush(), /disk full/);
  assert.equal(fail.mock.callCount(), 1);
  assert.equal((await load(file)).revision, 1);
  fail.mock.restore();
  await writer.flush();
  assert.equal((await load(file)).revision, 2);
});
