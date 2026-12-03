const fs = require('node:fs/promises');
const { encodeCampaign } = require('./campaigns.cjs');

function createCampaignWriter(onError, delay = 140) {
  const pending = new Map(), writes = new Map();
  let timer, deadline;

  async function write(file, state) {
    const temporary = file + '.autosave';
    const handle = await fs.open(temporary, 'w');
    try {
      await handle.writeFile(encodeCampaign(state), 'utf8');
      await handle.sync();
    } finally { await handle.close(); }
    await fs.rename(temporary, file);
  }
  function flushFile(file) {
    const current = writes.get(file);
    if (current) return current;
    if (!pending.has(file)) return Promise.resolve();
    const operation = (async () => {
      while (pending.has(file)) {
        const state = pending.get(file);
        pending.delete(file);
        try { await write(file, state); }
        catch (error) {
          if (!pending.has(file)) pending.set(file, state);
          throw error;
        }
      }
    })().finally(() => writes.delete(file));
    writes.set(file, operation);
    return operation;
  }
  async function flush() {
    clearTimeout(timer);
    clearTimeout(deadline);
    deadline = undefined;
    const files = new Set([...pending.keys(), ...writes.keys()]);
    await Promise.all([...files].map(flushFile));
  }
  return {
    save(file, state) {
      pending.set(file, state);
      clearTimeout(timer);
      timer = setTimeout(() => flush().catch(onError), delay);
      timer.unref();
      if (!deadline) {
        deadline = setTimeout(() => flush().catch(onError), Math.max(700, delay));
        deadline.unref();
      }
    },
    flush, flushFile
  };
}
module.exports = { createCampaignWriter };
