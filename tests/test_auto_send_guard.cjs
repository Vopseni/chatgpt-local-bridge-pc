"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../extension/auto-send-guard.js"), "utf8");

function createGuardHarness(initial = []) {
  const data = { clbpc_auto_sent_block_ids: [...initial] };
  const chrome = {
    storage: {
      local: {
        async get(key) { return { [key]: [...(data[key] || [])] }; },
        async set(values) { Object.assign(data, values); }
      }
    }
  };
  const context = { chrome, globalThis: null, Set, Array, Object };
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename: "auto-send-guard.js" });
  return { guard: context.ClbAutoSendGuard, data };
}

test("first claim persists IDs across a simulated full browser restart", async () => {
  const first = createGuardHarness();
  assert.equal(await first.guard.claim(["CLB-block-1"]), true);
  assert.deepEqual(first.data.clbpc_auto_sent_block_ids, ["CLB-block-1"]);

  const afterBrowserRestart = createGuardHarness(first.data.clbpc_auto_sent_block_ids);
  assert.equal(await afterBrowserRestart.guard.hasAny(["CLB-block-1"]), true);
  assert.equal(await afterBrowserRestart.guard.claim(["CLB-block-1"]), false);
});

test("repeated claim in the same instance is rejected", async () => {
  const { guard } = createGuardHarness();
  assert.equal(await guard.claim(["CLB-block-2"]), true);
  assert.equal(await guard.claim(["CLB-block-2"]), false);
});

test("concurrent claims cannot both reserve the same block", async () => {
  const { guard } = createGuardHarness();
  const results = await Promise.all([
    guard.claim(["CLB-block-3"]),
    guard.claim(["CLB-block-3"])
  ]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("a batch containing an already-sent block is rejected without adding new IDs", async () => {
  const { guard, data } = createGuardHarness(["CLB-block-4"]);
  assert.equal(await guard.claim(["CLB-block-4", "CLB-block-5"]), false);
  assert.deepEqual(data.clbpc_auto_sent_block_ids, ["CLB-block-4"]);
});
