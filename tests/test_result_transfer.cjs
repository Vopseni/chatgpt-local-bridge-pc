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


test("transfer acknowledgement inspection searches the live document, not only a cloned main subtree", () => {
  const popupSource = fs.readFileSync(
    path.join(__dirname, "..", "extension", "popup.js"),
    "utf8"
  );
  const start = popupSource.indexOf("function inspectTransferStateInPage(");
  const end = popupSource.indexOf("\nasync function inspectTransferState(", start);
  assert.ok(start >= 0 && end > start, "transfer inspection function must exist");
  const inspectSource = popupSource.slice(start, end);

  assert.ok(inspectSource.includes('document.querySelectorAll("body *")'));
  assert.ok(inspectSource.includes("markerCandidates"));
  assert.ok(inspectSource.includes('.replace(/\\s+/gu, " ")'));
  assert.ok(inspectSource.includes("acknowledgementCandidates"));
  assert.ok(inspectSource.includes("compareDocumentPosition"));
  assert.ok(inspectSource.includes("markerElementTag"));
  assert.ok(inspectSource.includes("acknowledgementElementTag"));
});
