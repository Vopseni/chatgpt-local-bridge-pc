"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "extension", "result-transfer.js"),
  "utf8"
);

function loadTransfer() {
  const context = { globalThis: {} };
  vm.runInNewContext(source, context, { filename: "result-transfer.js" });
  return context.globalThis.ClbResultTransfer;
}

test("automatic output parts preserve the exact payload and stay within 8,000 code points", () => {
  const transfer = loadTransfer();
  const payload = "строка🙂\n".repeat(2_600);
  const result = "CLB-RESULT-BEGIN | CLB-11111111-2222-4333-8444-555555555555\n" +
    payload +
    "CLB-RESULT-END | CLB-11111111-2222-4333-8444-555555555555";
  const parts = transfer.prepareAutoTransferParts(result);

  assert.ok(parts.length > 1);
  assert.equal(parts.map((part) => part.payload).join(""), result);
  assert.equal(parts.length, parts[0].total);

  parts.forEach((part, index) => {
    assert.equal(part.index, index + 1);
    assert.ok(Array.from(part.text).length <= 8_000);
    assert.ok(part.text.includes("CLBPC-OUTPUT-PART | " + (index + 1) + "/" + parts.length));
  });

  assert.match(parts[0].text, /Не анализируй и не пересказывай данные до получения последней части/);
  assert.doesNotMatch(parts[1].text, /Не анализируй и не пересказывай/);
});

test("next-part acknowledgement accepts only the expected short response", () => {
  const transfer = loadTransfer();
  assert.equal(transfer.isNextPartAcknowledgement("Жду следующую часть"), true);
  assert.equal(transfer.isNextPartAcknowledgement("  ЖДУ СЛЕДУЮЩУЮ ЧАСТЬ.  "), true);
  assert.equal(transfer.isNextPartAcknowledgement("Жду следующую часть, отправляй"), false);
  assert.equal(transfer.isNextPartAcknowledgement("Получил, начинаю анализ"), false);
  assert.equal(transfer.isNextPartAcknowledgement(""), false);
});


test("transfer acknowledgement requires a new exact assistant reply after the marked user message", () => {
  const popupSource = fs.readFileSync(
    path.join(__dirname, "..", "extension", "popup.js"),
    "utf8"
  );
  const start = popupSource.indexOf("function inspectTransferStateInPage(");
  const end = popupSource.indexOf("\nasync function inspectTransferState(", start);
  assert.ok(start >= 0 && end > start, "transfer inspection function must exist");
  const inspectSource = popupSource.slice(start, end);

  assert.ok(inspectSource.includes('document.querySelectorAll("body *")'));
  assert.ok(inspectSource.includes('data-message-author-role="user"'));
  assert.ok(inspectSource.includes('data-message-author-role="assistant"'));
  assert.ok(inspectSource.includes("baselineAssistantMessageCount"));
  assert.ok(inspectSource.includes("assistantMessagesAfterPart"));
  assert.ok(inspectSource.includes("newAssistantMessages"));
  assert.ok(inspectSource.includes("acknowledgementMessage"));
  assert.ok(inspectSource.includes("assistantMessages.length > baselineCount"));
  assert.ok(inspectSource.includes("exactAcknowledgementMatch"));
});

test("Page Reader preserves an already prepared manual transfer queue", () => {
  const popupSource = fs.readFileSync(
    path.join(__dirname, "..", "extension", "popup.js"),
    "utf8"
  );
  const start = popupSource.indexOf("async function runPageReader(");
  const end = popupSource.indexOf("\nasync function runCombinedWorkflow(", start);
  assert.ok(start >= 0 && end > start, "Page Reader function must exist");
  const readerSource = popupSource.slice(start, end);

  assert.ok(readerSource.includes("const preservePreparedResult = resultParts.length > 0"));
  assert.match(readerSource, /if\s*\(!preservePreparedResult\)\s*\{\s*resultElement\.textContent = ""/);
  assert.match(readerSource, /if\s*\(!preservePreparedResult\)\s*\{\s*resultElement\.textContent = JSON\.stringify/);
  assert.ok(readerSource.includes("if (!preservePreparedResult) resultElement.textContent = error.message"));
});
