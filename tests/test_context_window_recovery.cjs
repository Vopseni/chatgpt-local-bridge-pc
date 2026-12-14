"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const popup = fs.readFileSync(
  path.join(__dirname, "..", "extension", "popup.js"),
  "utf8"
);

test("a full ChatGPT context is detected and the New chat action is clicked", () => {
  assert.match(popup, /async function recoverFromFullContext\(tabId\)/);
  assert.match(popup, /Контекстное окно заполнено|context window is full/i);
  assert.match(popup, /новый чат|new chat/);
  assert.match(popup, /button\.click\(\)/);
  assert.match(popup, /После нажатия «Новый чат» поле ввода не стало доступно/);
});

test("new-chat pages are accepted as a temporary conversation until the first send", () => {
  assert.match(popup, /if \(!match\) return "new-chat"/);
  assert.match(popup, /: "new-chat";/);
  assert.match(popup, /async function refreshNewChatConversationKey\(tabId\)/);
  assert.match(popup, /await refreshNewChatConversationKey\(source\.tabId\)/);
});

test("context recovery runs before the result is inserted or transferred", () => {
  const start = popup.indexOf("async function insertAndMaybeSendResult(");
  const end = popup.indexOf("\nconst RESPONSE_STATUSES", start);
  assert.ok(start >= 0 && end > start);
  const workflow = popup.slice(start, end);
  const recovery = workflow.indexOf("recoverFromFullContext(sourceCheck.tabId)");
  const insertion = workflow.indexOf("insertResultIntoChatGPTComposer");
  const transfer = workflow.indexOf("sendOversizedResultInParts");
  assert.ok(recovery >= 0);
  assert.ok(insertion > recovery);
  assert.ok(transfer > recovery);
});

test("single-block execution also recovers before inserting its result", () => {
  const start = popup.indexOf("async function executeCodeBlock(");
  const end = popup.indexOf("\nasync function runPageReader", start);
  assert.ok(start >= 0 && end > start);
  const workflow = popup.slice(start, end);
  const recovery = workflow.indexOf("recoverFromFullContext(sourceCheck.tabId)");
  const insertion = workflow.indexOf("insertResultIntoChatGPTComposer");
  assert.ok(recovery >= 0);
  assert.ok(insertion > recovery);
});
