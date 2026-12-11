(function (root) {
  "use strict";
  const STORAGE_KEY = "clbpc_auto_sent_block_ids";
  const pending = new Set();

  async function readStored() {
    const stored = await chrome.storage.session.get(STORAGE_KEY);
    return new Set(Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : []);
  }

  async function hasAny(ids) {
    const stored = await readStored();
    return ids.some((id) => stored.has(id) || pending.has(id));
  }

  async function claim(ids) {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.some((id) => pending.has(id))) return false;
    uniqueIds.forEach((id) => pending.add(id));
    try {
      const stored = await readStored();
      if (uniqueIds.some((id) => stored.has(id))) {
        uniqueIds.forEach((id) => pending.delete(id));
        return false;
      }
      uniqueIds.forEach((id) => stored.add(id));
      await chrome.storage.session.set({ [STORAGE_KEY]: Array.from(stored) });
      return true;
    } catch (error) {
      uniqueIds.forEach((id) => pending.delete(id));
      throw error;
    }
  }

  root.ClbAutoSendGuard = Object.freeze({ hasAny, claim });
})(globalThis);
