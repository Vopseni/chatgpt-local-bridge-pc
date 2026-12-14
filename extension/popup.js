const NATIVE_HOST_NAME = "com.clbpc.native_host";
const NATIVE_TIMEOUT_MS = 15_000;
const EXECUTOR_TIMEOUT_MS = 130_000;
const COMPOSER_INSERTION_MAX_CHARS = 8_000;
const COMPOSER_OVERFLOW_INSTRUCTION =
  "CLBPC: вывод терминала превышает лимит автоматической вставки 8 000 символов. Полный результат не передан в это сообщение, но остаётся доступен в Side Panel. Пожалуйста, попроси меня скопировать вывод из Side Panel и отправить его несколькими последовательными частями, каждая не более 8 000 символов. После получения всех частей анализируй их в исходном порядке, не пропуская строки.";
function createLocalBridgeActivationMessage() {
  return `**Включи режим LocalBridge PC.**

**Пинг — Ок.**

**Прочитай полностью инструкцию для AI-ассистента:**  
[https://github.com/Vopseni/local-bridge-pc/blob/main/docs/ai-assistant-instructions.md](https://github.com/Vopseni/local-bridge-pc/blob/main/docs/ai-assistant-instructions.md)  
**Следуй инструкции в этом разговоре (обязательные правила):**  
1\\. Выполняй команды LocalBridge PC только через Bash. 
2\\. Команды оформляй отдельным Markdown-блоком с языком bash. 
3\\. Внутри CLB-блока размещай только команды Bash. Пояснения пиши отдельно, вне блока. 
4\\. Строки CLB-CODE-BEGIN и CLB-CODE-END сохраняй без изменений и комментариев. 
5\\. Используй один и тот же UUID в маркерах BEGIN и END. 
6\\. Не используй PowerShell или cmd вместо Bash. 
7\\. Не заявляй о выполнении команды, пока не получен и не проверен соответствующий CLB-RESULT. 
8\\. Работай только в этом текущем разговоре. 
9\\. Не создавай новый чат и не переключай разговоры, вкладки или окна.`;
}
function createClbResultBlock(response) {
  const resultId = "CLB-" + crypto.randomUUID();
  const payload = {
    status: response.status,
    decision: response.decision,
    result: response.result
  };
  if (response.error !== null) payload.error = response.error;

  return [
    "CLB-RESULT-BEGIN | " + resultId,
    JSON.stringify(payload, null, 2),
    "CLB-RESULT-END | " + resultId
  ].join("\n");
}

// This function is serialized into the ChatGPT tab. It only edits the composer;
// it deliberately does not submit the form or activate the Send button.
function insertTextIntoChatGPTComposer(resultText, expectedConversationKey) {
  const conversationMatch = location.pathname.match(/\/c\/([^/]+)/);
  const currentConversationKey = conversationMatch
    ? "conversation:" + decodeURIComponent(conversationMatch[1])
    : "new-chat";
  if (!expectedConversationKey || currentConversationKey !== expectedConversationKey) {
    return { inserted: false, reason: "Исходный разговор изменился непосредственно перед вставкой" };
  }

  const selectors = [
    "#prompt-textarea",
    '[data-testid="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    "textarea"
  ];

  let composer = null;
  for (const selector of selectors) {
    composer = Array.from(document.querySelectorAll(selector)).find((element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" &&
        style.visibility !== "hidden" &&
        element.getClientRects().length > 0 &&
        !element.disabled &&
        !element.readOnly;
    });
    if (composer) break;
  }

  if (!composer) {
    return { inserted: false, reason: "Поле ввода сообщения ChatGPT не найдено" };
  }

  const isContentEditable = composer.isContentEditable ||
    composer.getAttribute("contenteditable") === "true";
  const readText = () => isContentEditable
    ? (composer.innerText || composer.textContent || "")
    : String(composer.value || "");
  const beforeText = readText();
  const insertion = beforeText.trim() ? "\n\n" + resultText : resultText;
  composer.focus();

  if (isContentEditable) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);

    try {
      document.execCommand("insertText", false, insertion);
    } catch (_) {
      // The DOM fallback below is used only if the expected text is absent.
    }

    if (!readText().includes(resultText)) {
      const fallbackRange = document.createRange();
      fallbackRange.selectNodeContents(composer);
      fallbackRange.collapse(false);
      fallbackRange.insertNode(document.createTextNode(insertion));
      const caret = document.createRange();
      caret.selectNodeContents(composer);
      caret.collapse(false);
      selection.removeAllRanges();
      selection.addRange(caret);
    }
  } else {
    const end = composer.value.length;
    composer.setRangeText(insertion, end, end, "end");
  }

  composer.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: insertion
  }));

  const afterText = readText();
  if (!afterText.includes(resultText)) {
    return {
      inserted: false,
      reason: "Текст CLB-RESULT не обнаружен в поле ввода после попытки вставки",
      kind: isContentEditable ? "contenteditable" : "textarea",
      beforeLength: beforeText.length,
      afterLength: afterText.length,
      resultLength: resultText.length
    };
  }

  return {
    inserted: true,
    verified: true,
    kind: isContentEditable ? "contenteditable" : "textarea",
    beforeLength: beforeText.length,
    afterLength: afterText.length,
    resultLength: resultText.length
  };
}

function getConversationKeyFromUrl(url) {
  const parsedUrl = new URL(url);
  const allowedHosts = new Set(["chatgpt.com", "chat.openai.com"]);
  if (parsedUrl.protocol !== "https:" || !allowedHosts.has(parsedUrl.hostname)) {
    throw new Error("Исходная вкладка больше не открывает ChatGPT");
  }
  const match = parsedUrl.pathname.match(/\/c\/([^/]+)/);
  if (!match) return "new-chat";
  return "conversation:" + decodeURIComponent(match[1]);
}

// Runs in the already-active ChatGPT tab. It never navigates, focuses, or switches tabs.
async function sendActivationMessageInCurrentChat(message, expectedConversationKey) {
  const getCurrentConversationKey = () => {
    const match = location.pathname.match(/\/c\/([^/]+)/);
    return match ? "conversation:" + decodeURIComponent(match[1]) : "new-chat";
  };
  const diagnostics = {
    conversationMatchedInitially: false,
    composerFound: false,
    composerKind: null,
    composerTextVerified: false,
    sendButtonFound: false,
    sendButtonTestId: null,
    sendButtonAriaLabel: null,
    sendButtonInitiallyDisabled: null,
    sendAttempted: false,
    sendClickDispatched: false,
    composerLengthAfterAttempt: null,
    sendButtonDisabledAfterAttempt: null,
    newUserMessageCount: null,
    matchingMessageFound: false
  };
  if (!expectedConversationKey || expectedConversationKey === "new-chat" ||
      getCurrentConversationKey() !== expectedConversationKey) {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Не удалось подтвердить текущий открытый разговор. Ничего не отправлено." };
  }
  diagnostics.conversationMatchedInitially = true;

  const selectors = ["#prompt-textarea",'[data-testid="prompt-textarea"]','[contenteditable="true"][role="textbox"]',"textarea"];
  let composer = null;
  let composerSelector = null;
  for (const selector of selectors) {
    composer = Array.from(document.querySelectorAll(selector)).find((element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" &&
        element.getClientRects().length > 0 && !element.disabled && !element.readOnly;
    });
    if (composer) {
      composerSelector = selector;
      break;
    }
  }
  if (!composer) return { sent: false, sendAttempted: false, diagnostics,
    reason: "Поле ввода текущего разговора не найдено. Ничего не отправлено." };
  diagnostics.composerFound = true;
  const editable = composer.isContentEditable || composer.getAttribute("contenteditable") === "true";
  diagnostics.composerKind = editable ? "contenteditable" : "textarea";
  const readText = () => editable
    ? String(composer.innerText || composer.textContent || "")
    : String(composer.value || "");
  const normalizeComposer = (value) => String(value || "").replace(/\r\n?/g, "\n").replace(/\n/g, "").trim();
  if (readText().trim()) {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Поле ввода уже содержит текст. Черновик сохранён без изменений; отправка остановлена." };
  }

  composer.focus();
  let expectedEditorText = message;
  if (editable) {
    // Convert the activation message's limited Markdown subset to safe HTML.
    // All text is escaped before formatting; only HTTPS links are allowed.
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
    const renderInline = (value) => {
      let html = escapeHtml(value);
      html = html.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g,
        (_match, label, url) => '<a href="' + url + '">' + label + "</a>");
      html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      return html;
    };
    const sourceLines = message.replace(/\r\n?/g, "\n").split("\n");
    const htmlParts = [];
    let listItems = [];
    const flushList = () => {
      if (!listItems.length) return;
      htmlParts.push("<ol>" + listItems.map((item) => "<li>" + renderInline(item) + "</li>").join("") + "</ol>");
      listItems = [];
    };
    for (const rawLine of sourceLines) {
      const line = rawLine.trim();
      const item = line.match(/^\d+\\*\.\s+(.+)$/);
      if (item) {
        listItems.push(item[1]);
        continue;
      }
      flushList();
      if (!line) continue;
      htmlParts.push("<p>" + renderInline(line.replace(/\s{2,}$/g, "")) + "</p>");
    }
    flushList();
    const html = htmlParts.join("");
    const parsed = document.createElement("div");
    parsed.innerHTML = html;
    expectedEditorText = String(parsed.innerText || parsed.textContent || "");
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    let insertHtmlResult = false;
    let insertHtmlError = null;
    try {
      insertHtmlResult = document.execCommand("insertHTML", false, html);
    } catch (error) {
      insertHtmlError = String(error?.message || error);
    }
    const editorTextAfterInsert = readText();
    if (normalizeComposer(editorTextAfterInsert) !== normalizeComposer(expectedEditorText)) {
      return {
        sent: false,
        sendAttempted: false,
        diagnostics: {
          ...diagnostics,
          composerSelector,
          insertionMode: "insertHTML",
          insertHtmlResult,
          insertHtmlError,
          composerLengthAfterInsert: editorTextAfterInsert.length,
          expectedLength: expectedEditorText.length
        },
        reason: "ChatGPT не принял HTML-разметку через штатный редактор. Отправка не предпринималась."
      };
    }
  } else {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Для HTML-форматирования требуется штатный rich-text редактор ChatGPT. Отправка не предпринималась." };
  }
  composer.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertFromPaste",
    data: expectedEditorText
  }));
  if (getCurrentConversationKey() !== expectedConversationKey ||
      normalizeComposer(readText()) !== normalizeComposer(expectedEditorText)) {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Проверка разговора или текста не пройдена. Отправка не предпринималась." };
  }
  diagnostics.composerTextVerified = true;

  const isVisible = (element) => {
    if (!element || !element.getClientRects().length) return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
  };
  const isEnabled = (element) => isVisible(element) &&
    !element.disabled && element.getAttribute("aria-disabled") !== "true";
  const form = composer.closest("form");
  const composerAncestors = [];
  let ancestor = composer;
  for (let depth = 0; ancestor && depth < 7; depth++, ancestor = ancestor.parentElement) {
    composerAncestors.push(ancestor);
  }
  const sendSelectors = [
    'button[data-testid="send-button"]',
    'button[data-testid*="send" i]',
    'button[data-testid*="submit" i]',
    'button[aria-label*="Send" i]',
    'button[aria-label*="Отправ" i]',
    'button[title*="Send" i]',
    'button[title*="Отправ" i]'
  ];
  const findSendButton = () => {
    const scopes = form ? [form, ...composerAncestors] : composerAncestors;
    const visited = new Set();
    for (const scope of scopes) {
      if (!scope || visited.has(scope)) continue;
      visited.add(scope);
      for (const selector of sendSelectors) {
        const found = Array.from(scope.querySelectorAll(selector)).find(isVisible);
        if (found) return found;
      }
      // ChatGPT can place the submit control beside the contenteditable
      // element, outside its nearest form.
      const submit = Array.from(scope.querySelectorAll('button[type="submit"]')).find(isVisible);
      if (submit) return submit;
    }
    return null;
  };

  // ChatGPT swaps the empty-composer voice control for the send control
  // asynchronously after processing the inserted input. Do not inspect only
  // the pre-transition DOM: poll the live composer scope and re-query each time.
  let sendButton = findSendButton();
  const sendControlDeadline = Date.now() + 400;
  while (!sendButton && Date.now() < sendControlDeadline) {
    if (getCurrentConversationKey() !== expectedConversationKey ||
        normalizeComposer(readText()) !== normalizeComposer(expectedEditorText)) {
      return { sent: false, sendAttempted: false, diagnostics,
        reason: "До появления кнопки отправки изменились разговор или текст. Отправка не предпринималась." };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    sendButton = findSendButton();
  }
  if (!sendButton) {
    return { sent: false, sendAttempted: false, diagnostics: {
      ...diagnostics,
      composerSelector,
      visibleButtonCount: (form || document).querySelectorAll("button").length,
      composerHasForm: Boolean(form),
      composerAncestorButtonCounts: composerAncestors.map((node, depth) => ({
        depth,
        buttons: node.querySelectorAll("button").length,
        submits: node.querySelectorAll('button[type="submit"]').length
      })),
      visibleButtonDiagnostics: Array.from(document.querySelectorAll("button"))
        .filter(isVisible)
        .map((button) => ({
          testId: button.getAttribute("data-testid"),
          ariaLabel: button.getAttribute("aria-label"),
          title: button.getAttribute("title"),
          type: button.getAttribute("type"),
          disabled: Boolean(button.disabled),
          ariaDisabled: button.getAttribute("aria-disabled")
        }))
        .slice(-30)
    }, reason: "Текст подготовлен и проверен, но в форме редактора не обнаружена штатная кнопка отправки. Нажатие и отправка не предпринимались. Диагностика DOM (без текста сообщения): " + JSON.stringify({ composerSelector, composerHasForm: Boolean(form), composerAncestorButtonCounts: composerAncestors.map((node, depth) => ({ depth, buttons: node.querySelectorAll("button").length, submits: node.querySelectorAll('button[type="submit"]').length })), composerScopeButtons: composerAncestors.slice(5, 7).flatMap((scope, depthOffset) => Array.from(scope.querySelectorAll("button, [role='button']")).map((button, index) => ({ depth: depthOffset + 5, index, tag: button.tagName, role: button.getAttribute("role"), className: String(button.className || "").slice(0, 180), testId: button.getAttribute("data-testid"), ariaLabel: button.getAttribute("aria-label"), title: button.getAttribute("title"), type: button.getAttribute("type"), disabled: Boolean(button.disabled), ariaDisabled: button.getAttribute("aria-disabled"), textLength: String(button.innerText || button.textContent || "").trim().length, svg: Array.from(button.querySelectorAll("svg")).slice(0, 2).map((svg) => ({ className: String(svg.getAttribute("class") || "").slice(0, 160), ariaLabel: svg.getAttribute("aria-label"), dataIcon: svg.getAttribute("data-icon"), dataTestId: svg.getAttribute("data-testid"), viewBox: svg.getAttribute("viewBox"), pathCount: svg.querySelectorAll("path").length, pathD: svg.querySelector("path")?.getAttribute("d")?.slice(0, 100) || null })), parentClass: String(button.parentElement?.className || "").slice(0, 180), composerRelation: button.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING ? "button-before-composer" : button.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_PRECEDING ? "button-after-composer" : "same-or-disconnected" }))).slice(0, 16), visibleButtonDiagnostics: Array.from(document.querySelectorAll("button, [role='button']")).filter(isVisible).map((button) => ({ tag: button.tagName, role: button.getAttribute("role"), testId: button.getAttribute("data-testid"), ariaLabel: button.getAttribute("aria-label"), title: button.getAttribute("title"), type: button.getAttribute("type"), disabled: Boolean(button.disabled), ariaDisabled: button.getAttribute("aria-disabled") })).slice(-40) }) };
  }
  diagnostics.sendButtonFound = true;
  diagnostics.sendButtonTestId = sendButton.getAttribute("data-testid");
  diagnostics.sendButtonAriaLabel = sendButton.getAttribute("aria-label");
  diagnostics.sendButtonInitiallyDisabled = !isEnabled(sendButton);

  // The editor can display the inserted text before the application has
  // processed its input event and enabled the submit control.
  const enableDeadline = Date.now() + 2500;
  while (!isEnabled(sendButton) && Date.now() < enableDeadline) {
    if (getCurrentConversationKey() !== expectedConversationKey ||
        normalizeComposer(readText()) !== normalizeComposer(expectedEditorText)) {
      return { sent: false, sendAttempted: false, diagnostics,
        reason: "До отправки изменились разговор или текст. Отправка не предпринималась." };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    sendButton = findSendButton() || sendButton;
  }
  if (!isEnabled(sendButton)) {
    return { sent: false, sendAttempted: false, diagnostics: {
      ...diagnostics,
      sendButtonTestId: sendButton.getAttribute("data-testid"),
      sendButtonAriaLabel: sendButton.getAttribute("aria-label"),
      sendButtonDisabledAfterWait: true
    }, reason: "Кнопка отправки найдена, но ChatGPT оставил её неактивной после ввода текста. Отправка не предпринималась." };
  }

  if (getCurrentConversationKey() !== expectedConversationKey ||
      normalizeComposer(readText()) !== normalizeComposer(expectedEditorText) ||
      !isEnabled(sendButton)) {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Перед нажатием изменились разговор, текст или состояние кнопки. Отправка не предпринималась." };
  }

  diagnostics.sendButtonFound = true;
  diagnostics.sendButtonTestId = sendButton.getAttribute("data-testid");
  diagnostics.sendButtonAriaLabel = sendButton.getAttribute("aria-label");
  diagnostics.sendButtonInitiallyDisabled = Boolean(sendButton.disabled) ||
    sendButton.getAttribute("aria-disabled") === "true";

  if (getCurrentConversationKey() !== expectedConversationKey ||
      normalizeComposer(readText()) !== normalizeComposer(expectedEditorText) ||
      !isEnabled(sendButton)) {
    return { sent: false, sendAttempted: false, diagnostics,
      reason: "Перед нажатием изменились разговор, текст или состояние кнопки. Отправка не предпринималась." };
  }

  const normalizeMessage = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const expectedFirstLine = normalizeMessage(message.split("\n")[0].replace(/\*\*/g, ""));
  const expectedInstructionUrl = "https://github.com/Vopseni/local-bridge-pc/blob/main/docs/ai-assistant-instructions.md";
  const expectedPingLine = normalizeMessage("Пинг — Ок.");
  const getUserMessages = () => Array.from(document.querySelectorAll('[data-message-author-role="user"]'));
  const getMessageSignatureCounts = (elements) => {
    const counts = new Map();
    for (const element of elements) {
      const signature = normalizeMessage(element.innerText || element.textContent || "");
      if (signature) counts.set(signature, (counts.get(signature) || 0) + 1);
    }
    return counts;
  };
  const baselineUserMessages = getUserMessages();
  const baselineMessageCount = baselineUserMessages.length;
  const baselineMessageSignatureCounts = getMessageSignatureCounts(baselineUserMessages);

  diagnostics.sendAttempted = true;
  try {
    sendButton.click();
    diagnostics.sendClickDispatched = true;
  } catch (error) {
    return { sent: false, sendAttempted: true, diagnostics,
      reason: "Вызов штатной кнопки отправки завершился ошибкой: " + String(error?.message || error) };
  }

  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (getCurrentConversationKey() !== expectedConversationKey) {
      return { sent: false, sendAttempted: true, diagnostics,
        reason: "После попытки отправки изменился разговор. Результат отправки не подтверждён." };
    }
    const userMessages = getUserMessages();
    const currentMessageSignatureCounts = getMessageSignatureCounts(userMessages);
    diagnostics.newUserMessageCount = Math.max(0, userMessages.length - baselineMessageCount);
    const delivered = Array.from(currentMessageSignatureCounts.entries()).some(([content, count]) => {
      const baselineCount = baselineMessageSignatureCounts.get(content) || 0;
      if (count <= baselineCount ||
          !content.includes(expectedFirstLine) ||
          !content.includes(expectedPingLine)) {
        return false;
      }
      const sameContentMessages = userMessages.filter((element) =>
        normalizeMessage(element.innerText || element.textContent || "") === content
      );
      const newlyAppearedMessages = sameContentMessages.slice(baselineCount);
      return newlyAppearedMessages.some((element) =>
        content.includes(expectedInstructionUrl) ||
        Array.from(element.querySelectorAll("a[href]")).some((link) =>
          link.href === expectedInstructionUrl ||
          link.getAttribute("href") === expectedInstructionUrl
        )
      );
    });
    diagnostics.matchingMessageFound = delivered;
    diagnostics.composerLengthAfterAttempt = readText().length;
    diagnostics.composerEmptyAfterAttempt = !readText().trim();
    diagnostics.sendButtonDisabledAfterAttempt = Boolean(sendButton.disabled) ||
      sendButton.getAttribute("aria-disabled") === "true";
    if (delivered) {
      return { sent: true, sendAttempted: true, conversationKey: expectedConversationKey, diagnostics };
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  return {
    sent: false,
    sendAttempted: true,
    diagnostics,
    reason: "Попытка вызова штатной кнопки отправки выполнена, но появление сообщения в текущем разговоре за 12 секунд не подтверждено. Это не доказывает, что кнопка сработала. Не нажимай повторно, пока не проверишь чат."
  };
}

// Runs inside the original ChatGPT tab. It returns identifiers and lengths only,
// never conversation text.
function readConversationSnapshotInPage() {
  const match = location.pathname.match(/\/c\/([^/]+)/);
  const conversationKey = match
    ? "conversation:" + decodeURIComponent(match[1])
    : "new-chat";
  const nodes = Array.from(document.querySelectorAll(
    '[data-testid^="conversation-turn-"], [data-message-id]'
  ));
  const activity = nodes.map((element) => [
    element.getAttribute("data-testid") || "",
    element.getAttribute("data-message-id") || "",
    element.getAttribute("data-turn") || "",
    element.getAttribute("data-message-author-role") || "",
    (element.innerText || element.textContent || "").length
  ]);
  const mainClone = document.querySelector("main")?.cloneNode(true);
  if (mainClone) {
    mainClone.querySelectorAll(
      '#prompt-textarea, [data-testid="prompt-textarea"], [contenteditable="true"][role="textbox"], textarea'
    ).forEach((element) => {
      const form = element.closest("form");
      (form || element).remove();
    });
  }
  const conversationText = mainClone?.textContent || "";
  let conversationHash = 2166136261;
  for (let index = 0; index < conversationText.length; index += 1) {
    conversationHash ^= conversationText.charCodeAt(index);
    conversationHash = Math.imul(conversationHash, 16777619);
  }
  return {
    conversationKey,
    activityFingerprint: JSON.stringify({
      nodes: activity,
      conversationTextLength: conversationText.length,
      conversationTextHash: (conversationHash >>> 0).toString(16)
    })
  };
}

async function ensureSourceTabActive() {
  if (!sourceTabContext || !Number.isInteger(sourceTabContext.tabId)) {
    throw new Error("Сначала выполни «Прочитать блоки» в нужном разговоре");
  }

  let tab;
  try {
    tab = await chrome.tabs.get(sourceTabContext.tabId);
  } catch (_) {
    throw new Error("Исходная вкладка ChatGPT закрыта. Отправка и вставка остановлены.");
  }
  if (!tab?.url || getConversationKeyFromUrl(tab.url) !== sourceTabContext.conversationKey) {
    throw new Error("В исходной вкладке открыт другой разговор. Вставка и отправка остановлены.");
  }

  if (Number.isInteger(tab.windowId)) {
    await chrome.windows.update(tab.windowId, { focused: true });
  }
  await chrome.tabs.update(sourceTabContext.tabId, { active: true });

  tab = await chrome.tabs.get(sourceTabContext.tabId);
  if (!tab?.url || getConversationKeyFromUrl(tab.url) !== sourceTabContext.conversationKey) {
    throw new Error("Исходный разговор изменился. Вставка и отправка остановлены.");
  }

  const injected = await chrome.scripting.executeScript({
    target: { tabId: sourceTabContext.tabId },
    func: readConversationSnapshotInPage
  });
  const snapshot = injected?.[0]?.result;
  if (!snapshot || snapshot.conversationKey !== sourceTabContext.conversationKey) {
    throw new Error("Не удалось подтвердить исходный разговор. Вставка и отправка остановлены.");
  }
  return {
    tabId: sourceTabContext.tabId,
    activityChanged: snapshot.activityFingerprint !== sourceTabContext.activityFingerprint,
    activityFingerprint: snapshot.activityFingerprint
  };
}

async function recoverFromFullContext(tabId) {
  const detected = await chrome.scripting.executeScript({
    target: { tabId },
    func: function recoverFullContextInPage() {
      const bodyText = document.body?.innerText || "";
      if (!/Контекстное окно заполнено|context window is full/i.test(bodyText)) return { needed: false };
      const normalize = (value) => String(value || "").replace(/\s+/gu, " ").trim().toLocaleLowerCase();
      const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
      const button = buttons.find((element) => {
        if (!element.getClientRects().length || element.disabled) return false;
        const labels = [element.innerText, element.getAttribute("aria-label"),
          element.getAttribute("title"), element.getAttribute("data-testid")].map(normalize);
        return labels.some((label) =>
          /^(новый чат|new chat)$/.test(label) || /create-new-chat|new-chat/.test(label)
        );
      });
      if (!button) return { needed: true, clicked: false };
      button.click();
      return { needed: true, clicked: true };
    }
  });
  const outcome = detected?.[0]?.result;
  if (!outcome?.needed) return null;
  if (!outcome.clicked) throw new Error("ChatGPT сообщил о заполненном контекстном окне, но кнопку «Новый чат» найти не удалось. Вывод сохранён в Side Panel.");
  const deadline = Date.now() + 20_000;
  let snapshot = null;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (!tab?.url) throw new Error("Вкладка ChatGPT закрыта во время перехода в новый чат.");
    const key = getConversationKeyFromUrl(tab.url);
    const ready = await chrome.scripting.executeScript({
      target: { tabId },
      func: function inspectNewChatReady() {
        const selectors = ["#prompt-textarea", '[data-testid="prompt-textarea"]',
          '[contenteditable="true"][role="textbox"]', "textarea"];
        const composer = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)))
          .find((element) => {
            const style = window.getComputedStyle(element);
            return style.display !== "none" && style.visibility !== "hidden" &&
              element.getClientRects().length > 0 && !element.disabled && !element.readOnly;
          });
        return Boolean(composer);
      }
    });
    if (ready?.[0]?.result) {
      const captured = await chrome.scripting.executeScript({target:{tabId},func:readConversationSnapshotInPage});
      snapshot = captured?.[0]?.result;
      if (snapshot?.conversationKey === key) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  if (!snapshot) throw new Error("После нажатия «Новый чат» поле ввода не стало доступно. Вывод сохранён в Side Panel.");
  sourceTabContext.conversationKey = snapshot.conversationKey;
  sourceTabContext.activityFingerprint = snapshot.activityFingerprint;
  return snapshot;
}

async function refreshNewChatConversationKey(tabId) {
  if (sourceTabContext?.conversationKey !== "new-chat") return;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.url) {
      const key = getConversationKeyFromUrl(tab.url);
      if (key !== "new-chat") {
        const captured = await chrome.scripting.executeScript({target:{tabId},func:readConversationSnapshotInPage});
        const snapshot = captured?.[0]?.result;
        if (snapshot?.conversationKey === key) {
          sourceTabContext.conversationKey = key;
          sourceTabContext.activityFingerprint = snapshot.activityFingerprint;
          return;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Не удалось подтвердить ID нового разговора после отправки первой части.");
}

async function insertResultIntoChatGPTComposer(tabId, resultBlock) {
  const injected = await chrome.scripting.executeScript({
    target: { tabId },
    func: insertTextIntoChatGPTComposer,
    args: [resultBlock, sourceTabContext?.conversationKey]
  });
  const outcome = injected?.[0]?.result;
  if (!outcome?.inserted || outcome.verified !== true) {
    const details = outcome?.reason || "Не удалось подтвердить вставку в поле сообщения";
    throw new Error(details);
  }
  return outcome;
}
function inspectChatGPTComposerInPage(expectedConversationKey) {
  const conversationMatch = location.pathname.match(/\/c\/([^/]+)/);
  const currentConversationKey = conversationMatch
    ? "conversation:" + decodeURIComponent(conversationMatch[1])
    : "new-chat";
  if (!expectedConversationKey || currentConversationKey !== expectedConversationKey) {
    return { found: false, hasText: false, textLength: 0, reason: "Исходный разговор изменился" };
  }
  const selectors = [
    "#prompt-textarea",
    '[data-testid="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    "textarea"
  ];
  let composer = null;
  for (const selector of selectors) {
    composer = Array.from(document.querySelectorAll(selector)).find((element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" &&
        element.getClientRects().length > 0 && !element.disabled && !element.readOnly;
    });
    if (composer) break;
  }
  if (!composer) return { found: false, hasText: false, textLength: 0 };
  const editable = composer.isContentEditable || composer.getAttribute("contenteditable") === "true";
  const text = editable ? (composer.innerText || composer.textContent || "") : String(composer.value || "");
  let fingerprint = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    fingerprint ^= text.charCodeAt(index);
    fingerprint = Math.imul(fingerprint, 16777619);
  }
  return {
    found: true,
    hasText: Boolean(text.trim()),
    textLength: text.length,
    textFingerprint: (fingerprint >>> 0).toString(16)
  };
}

function clickChatGPTSendButtonInPage(expectedComposerMarker, expectedConversationKey) {
  const conversationMatch = location.pathname.match(/\/c\/([^/]+)/);
  const currentConversationKey = conversationMatch
    ? "conversation:" + decodeURIComponent(conversationMatch[1])
    : "new-chat";
  if (!expectedConversationKey || currentConversationKey !== expectedConversationKey) {
    return { sent: false, reason: "Исходный разговор изменился непосредственно перед отправкой" };
  }
  const selectors = [
    'button[data-testid="send-button"]',
    'button[aria-label="Send prompt"]',
    'button[aria-label="Отправить"]'
  ];
  let sendButton = null;
  for (const selector of selectors) {
    sendButton = Array.from(document.querySelectorAll(selector)).find((element) =>
      element.getClientRects().length > 0 && !element.disabled
    );
    if (sendButton) break;
  }
  if (!sendButton) return { sent: false, reason: "Активная кнопка Send не найдена" };

  const inputs = [
    "#prompt-textarea",
    '[data-testid="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    "textarea"
  ];
  let field = null;
  for (const selector of inputs) {
    field = Array.from(document.querySelectorAll(selector)).find((element) =>
      element.getClientRects().length > 0 && !element.disabled && !element.readOnly
    );
    if (field) break;
  }
  const text = field && (field.isContentEditable || field.getAttribute("contenteditable") === "true")
    ? (field.innerText || field.textContent || "")
    : String(field?.value || "");
  if (!expectedComposerMarker || !text.includes(expectedComposerMarker)) {
    return { sent: false, reason: "Маркер текущего сообщения не найден в composer непосредственно перед отправкой" };
  }
  sendButton.click();
  return { sent: true };
}

async function inspectComposer(tabId, conversationKey) {
  const injected = await chrome.scripting.executeScript({
    target: { tabId },
    func: inspectChatGPTComposerInPage,
    args: [conversationKey]
  });
  const outcome = injected?.[0]?.result;
  if (!outcome?.found) throw new Error(outcome?.reason || "Поле ввода сообщения ChatGPT не найдено");
  return outcome;
}

async function clickSend(tabId, resultText, conversationKey) {
  const markerMatch = resultText.match(/^CLB-RESULT-BEGIN\s*\|\s*(CLB-[0-9a-f-]{36})/m);
  if (!markerMatch) throw new Error("Не удалось определить ID CLB-RESULT для безопасной проверки отправки");
  return clickSendWithMarker(tabId, markerMatch[1], conversationKey);
}

async function clickSendWithMarker(tabId, expectedComposerMarker, conversationKey) {
  const injected = await chrome.scripting.executeScript({
    target: { tabId },
    func: clickChatGPTSendButtonInPage,
    args: [expectedComposerMarker, conversationKey]
  });
  const outcome = injected?.[0]?.result;
  if (!outcome?.sent) throw new Error(outcome?.reason || "Не удалось подтвердить отправку");
  return outcome;
}

function inspectTransferStateInPage(
  expectedConversationKey,
  partMarker,
  acknowledgementText,
  baselineAssistantMessageCount
) {
  const match = location.pathname.match(/\/c\/([^/]+)/);
  const conversationKey = match
    ? "conversation:" + decodeURIComponent(match[1])
    : "new-chat";

  if (!expectedConversationKey || conversationKey !== expectedConversationKey) {
    return { valid: false, reason: "Исходный разговор изменился во время передачи частей" };
  }

  const main = document.querySelector("main");
  const mainClone = main?.cloneNode(true);

  if (mainClone) {
    mainClone.querySelectorAll(
      '#prompt-textarea, [data-testid="prompt-textarea"], [contenteditable="true"][role="textbox"], textarea'
    ).forEach((element) => {
      (element.closest("form") || element).remove();
    });
  }

  const conversationText = mainClone?.textContent || "";
  const visibleText = mainClone?.innerText || conversationText;
  const activityNodes = Array.from(document.querySelectorAll(
    '[data-testid^="conversation-turn-"], [data-message-id]'
  ));

  const activity = activityNodes.map((element) => [
    element.getAttribute("data-testid") || "",
    element.getAttribute("data-message-id") || "",
    element.getAttribute("data-turn") || "",
    element.getAttribute("data-message-author-role") || "",
    (element.innerText || element.textContent || "").length
  ]);

  let conversationHash = 2166136261;
  for (let index = 0; index < conversationText.length; index += 1) {
    conversationHash ^= conversationText.charCodeAt(index);
    conversationHash = Math.imul(conversationHash, 16777619);
  }

  const activityFingerprint = JSON.stringify({
    nodes: activity,
    conversationTextLength: conversationText.length,
    conversationTextHash: (conversationHash >>> 0).toString(16)
  });

  const normalize = (value) => String(value || "")
    .replace(/\s+/gu, " ").trim().toLocaleLowerCase();

  const marker = normalize(partMarker);
  const acknowledgement = normalize(acknowledgementText);

  const renderedElements = Array.from(document.querySelectorAll("body *")).filter((element) => {
    if (!element.getClientRects().length) return false;
    if (element.closest(
      '#prompt-textarea, [data-testid="prompt-textarea"], [contenteditable="true"][role="textbox"], textarea'
    )) return false;
    return true;
  });

  const markerCandidates = marker
    ? renderedElements.filter((element) =>
        normalize(element.innerText || element.textContent).includes(marker))
    : [];

  markerCandidates.sort((left, right) =>
    (left.innerText || left.textContent || "").length -
    (right.innerText || right.textContent || "").length
  );

  const markerElement = markerCandidates[0] || null;
  const userMessages = Array.from(document.querySelectorAll(
    '[data-message-author-role="user"]'
  ));
  const assistantMessages = Array.from(document.querySelectorAll(
    '[data-message-author-role="assistant"]'
  ));

  const userMessage = userMessages.find((element) =>
    marker && normalize(element.innerText || element.textContent).includes(marker)
  ) || null;

  const assistantMessagesAfterPart = userMessage
    ? assistantMessages.filter((element) =>
        Boolean(userMessage.compareDocumentPosition(element) & 4))
    : [];

  const newAssistantMessages = assistantMessagesAfterPart.filter((element) => {
    const text = normalize(element.innerText || element.textContent);
    return text.length > 0;
  });

  const acknowledgementMessage = newAssistantMessages.find((element) =>
    normalize(element.innerText || element.textContent) === acknowledgement
  ) || null;

  const baselineCount = Number.isInteger(baselineAssistantMessageCount)
    ? baselineAssistantMessageCount
    : assistantMessages.length;

  const acknowledgementAfterPart = Boolean(
    userMessage &&
    acknowledgementMessage &&
    assistantMessages.length > baselineCount
  );

  const stopSelectors = [
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop response" i]',
    'button[aria-label*="Остановить" i]'
  ];

  const stopButtonStates = stopSelectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector)).map((element) => ({
      selector,
      visible: element.getClientRects().length > 0,
      disabled: Boolean(element.disabled)
    }))
  );

  return {
    valid: true,
    conversationKey,
    activityFingerprint,
    acknowledgementAfterPart,
    generating: stopButtonStates.some((state) =>
      state.visible && !state.disabled
    ),
    visibleTextLength: visibleText.length,
    diagnostics: {
      mainFound: Boolean(main),
      documentElementCount: renderedElements.length,
      userMessageCount: userMessages.length,
      assistantMessageCount: assistantMessages.length,
      baselineAssistantMessageCount: baselineCount,
      markerCandidateCount: markerCandidates.length,
      markerFound: Boolean(markerElement),
      markerElementTag: markerElement?.tagName || null,
      markerElementRole: markerElement?.getAttribute("data-message-author-role") || null,
      markerElementTestId: markerElement?.getAttribute("data-testid") || null,
      markerUserMessageFound: Boolean(userMessage),
      assistantMessagesAfterPart: assistantMessagesAfterPart.length,
      newAssistantMessages: newAssistantMessages.length,
      acknowledgementFound: Boolean(acknowledgementMessage),
      exactAcknowledgementMatch: acknowledgementAfterPart,
      stopButtonStates
    }
  };
}
async function inspectTransferState(tabId, partMarker, baselineState = null) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab?.url || getConversationKeyFromUrl(tab.url) !== sourceTabContext?.conversationKey) {
    throw new Error("Исходная вкладка или разговор изменились во время передачи частей");
  }
  const injected = await chrome.scripting.executeScript({
    target: { tabId },
    func: inspectTransferStateInPage,
    args: [
      sourceTabContext.conversationKey,
      partMarker || "",
      ClbResultTransfer.NEXT_PART_ACKNOWLEDGEMENT,
      baselineState?.diagnostics?.assistantMessageCount ?? null
    ]
  });
  const state = injected?.[0]?.result;
  if (!state?.valid) {
    throw new Error(state?.reason || "Не удалось проверить состояние передачи в исходном разговоре");
  }
  return state;
}

async function waitForNextPartAcknowledgement(tabId, baselineState, part) {
  const deadline = Date.now() + 180_000;
  let lastState = null;
  let stableAcknowledgementFingerprint = null;
  let stableAcknowledgementCount = 0;

  while (Date.now() < deadline) {
    lastState = await inspectTransferState(tabId, part.marker, baselineState);

    if (lastState.acknowledgementAfterPart && !lastState.generating) {
      if (lastState.activityFingerprint === stableAcknowledgementFingerprint) {
        stableAcknowledgementCount += 1;
      } else {
        stableAcknowledgementFingerprint = lastState.activityFingerprint;
        stableAcknowledgementCount = 1;
      }

      if (stableAcknowledgementCount >= 2) return lastState;
    } else {
      stableAcknowledgementFingerprint = null;
      stableAcknowledgementCount = 0;
    }

    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }

  const diagnostics = lastState?.diagnostics || {};
  const reason = diagnostics.acknowledgementFound
    ? "Подтверждение найдено, но не удалось подтвердить завершение и стабильность ответа."
    : "Новое точное подтверждение не найдено в сообщении ассистента после отправленной части.";

  throw new Error(
    "Автоматическая передача остановлена после части " +
    part.index + "/" + part.total + ": " + reason +
    " Диагностика DOM (без текста сообщений): " + JSON.stringify({
      mainFound: diagnostics.mainFound ?? false,
      documentElementCount: diagnostics.documentElementCount ?? 0,
      userMessageCount: diagnostics.userMessageCount ?? 0,
      assistantMessageCount: diagnostics.assistantMessageCount ?? 0,
      baselineAssistantMessageCount: diagnostics.baselineAssistantMessageCount ?? 0,
      markerCandidateCount: diagnostics.markerCandidateCount ?? 0,
      markerFound: diagnostics.markerFound ?? false,
      markerUserMessageFound: diagnostics.markerUserMessageFound ?? false,
      markerElementTag: diagnostics.markerElementTag ?? null,
      markerElementRole: diagnostics.markerElementRole ?? null,
      markerElementTestId: diagnostics.markerElementTestId ?? null,
      acknowledgementFound: diagnostics.acknowledgementFound ?? false,
      assistantMessagesAfterPart: diagnostics.assistantMessagesAfterPart ?? 0,
      newAssistantMessages: diagnostics.newAssistantMessages ?? 0,
      exactAcknowledgementMatch: diagnostics.exactAcknowledgementMatch ?? false,
      stopButtonStates: diagnostics.stopButtonStates ?? []
    }) + ". Следующие части не отправлены."
  );
}

async function sendOversizedResultInParts(parts, blockIds, approvedActivityFingerprint, composerSnapshot) {
  let sentParts = 0;
  let idsClaimed = false;
  try {
    for (const part of parts) {
      const source = await ensureSourceTabActive();
      if (source.activityFingerprint !== approvedActivityFingerprint) {
        throw new Error("В исходном разговоре появилась новая активность. Передача остановлена.");
      }

      const currentComposer = await inspectComposer(source.tabId, sourceTabContext.conversationKey);
      if (sentParts === 0) {
        if (composerSnapshot && currentComposer.textFingerprint !== composerSnapshot.textFingerprint) {
          throw new Error("Поле ввода изменилось после подтверждения. Передача остановлена без отправки этой части.");
        }
      } else if (currentComposer.hasText) {
        throw new Error("В поле ввода появился новый текст. Следующая часть не добавлена и не отправлена.");
      }

      const baselineState = await inspectTransferState(source.tabId, part.marker);
      if (!idsClaimed) {
        if (!(await ClbAutoSendGuard.claim(blockIds))) {
          throw new Error("Автоматическая передача остановлена защитой от повторной отправки.");
        }
        idsClaimed = true;
      }
      await insertResultIntoChatGPTComposer(source.tabId, part.text);
      await clickSendWithMarker(source.tabId, part.marker, sourceTabContext.conversationKey);
      if (sourceTabContext.conversationKey === "new-chat") {
        await refreshNewChatConversationKey(source.tabId);
      }
      sentParts += 1;
      nextResultPartIndex = sentParts;
      updateCopyButton();

      if (part.index < part.total) {
        statusElement.textContent = "Отправлена часть " + part.index + "/" + part.total +
          ". Ожидаю от ChatGPT подтверждение «Жду следующую часть»…";
        const acknowledgement = await waitForNextPartAcknowledgement(
          source.tabId, baselineState, part
        );
        approvedActivityFingerprint = acknowledgement.activityFingerprint;
      }
    }

    statusElement.textContent = "Все " + parts.length +
      " частей автоматически отправлены в исходный разговор. ChatGPT получил полный вывод и может начинать анализ.";
    partsProgressElement.textContent = "Автоматически отправлено частей: " + parts.length + "/" + parts.length + ".";
  } catch (error) {
    nextResultPartIndex = sentParts;
    updateCopyButton();
    partsProgressElement.textContent = sentParts === 0
      ? "Автоматическая передача не отправила ни одной части; доступна ручная передача."
      : "Автоматически отправлено частей: " + sentParts + "/" + parts.length +
        ". Следующая часть доступна для ручной передачи.";
    throw new Error(
      "Автоматическая передача остановлена после " + sentParts + "/" + parts.length +
      " частей: " + String(error?.message || error) +
      (sentParts < parts.length ? ". Оставшиеся части доступны в Side Panel для ручной передачи." : "")
    );
  }
}

function askForConfirmation(message) {
  if (pendingConfirmationResolver) pendingConfirmationResolver(false);
  confirmationMessageElement.textContent = message;
  confirmationPanelElement.hidden = false;
  return new Promise((resolve) => {
    pendingConfirmationResolver = resolve;
  });
}

function resolveConfirmation(approved) {
  if (!pendingConfirmationResolver) return;
  const resolve = pendingConfirmationResolver;
  pendingConfirmationResolver = null;
  confirmationPanelElement.hidden = true;
  resolve(approved);
}

async function insertAndMaybeSendResult(resultText, autoSend, blockIds) {
  const tooLarge = Array.from(resultText).length > COMPOSER_INSERTION_MAX_CHARS;
  if (tooLarge) {
    resultParts = prepareResultParts(resultText);
    nextResultPartIndex = 0;
    updateCopyButton();
  }

  let sourceCheck = await ensureSourceTabActive();
  const recovered = await recoverFromFullContext(sourceCheck.tabId);
  if (recovered) sourceCheck = await ensureSourceTabActive();
  let approvedActivityFingerprint = sourceCheck.activityFingerprint;
  const composerText = tooLarge ? COMPOSER_OVERFLOW_INSTRUCTION : resultText;

  let composerSnapshot = null;
  if (autoSend) {
    if (await ClbAutoSendGuard.hasAny(blockIds)) {
      statusElement.textContent = "Автоотправка остановлена: один из блоков уже отправлялся. Результат оставлен в Side Panel.";
      return;
    }

    if (sourceCheck.activityChanged) {
      const approved = await askForConfirmation(
        "В этом же разговоре за время выполнения появилась новая активность. Вы действительно хотите отправить ещё и результат выполнения?"
      );
      if (!approved) {
        statusElement.textContent = "Отправка отменена. Результат оставлен в Side Panel.";
        return;
      }
      approvedActivityFingerprint = sourceCheck.activityFingerprint;
    }

    composerSnapshot = await inspectComposer(sourceCheck.tabId, sourceTabContext.conversationKey);
    if (composerSnapshot.hasText) {
      const approved = await askForConfirmation(
        "Вы действительно хотите отправить еще и ваш текст? При подтверждении первая часть результата будет добавлена после него."
      );
      if (!approved) {
        statusElement.textContent = "Отправка отменена. Ваш текст не изменён; результат оставлен в Side Panel.";
        return;
      }
    }
  }

  const finalCheck = await ensureSourceTabActive();
  if (autoSend) {
    if (finalCheck.activityFingerprint !== approvedActivityFingerprint) {
      const approved = await askForConfirmation(
        "В исходном разговоре снова появилась новая активность. Всё равно отправить результат?"
      );
      if (!approved) {
        statusElement.textContent = "Отправка отменена. Результат оставлен в Side Panel.";
        return;
      }
      approvedActivityFingerprint = finalCheck.activityFingerprint;
    }
    const latestComposer = await inspectComposer(finalCheck.tabId, sourceTabContext.conversationKey);
    if (composerSnapshot && latestComposer.textFingerprint !== composerSnapshot.textFingerprint) {
      const approved = await askForConfirmation(
        "Поле ввода изменилось после предыдущей проверки. Вы действительно хотите отправить весь текущий текст вместе с результатом?"
      );
      if (!approved) {
        statusElement.textContent = "Отправка отменена. Поле ввода не изменено; результат оставлен в Side Panel.";
        return;
      }
      composerSnapshot = latestComposer;
    }
  }

  if (autoSend && tooLarge) {
    const transferParts = ClbResultTransfer.prepareAutoTransferParts(resultText);
    await sendOversizedResultInParts(
      transferParts, blockIds, finalCheck.activityFingerprint, composerSnapshot
    );
    return;
  }

  const insertion = await insertResultIntoChatGPTComposer(finalCheck.tabId, composerText);
  if (!autoSend) {
    statusElement.textContent = tooLarge
      ? "Результат превышает 8 000 символов. Вставлена инструкция; полный вывод доступен в Side Panel для копирования частями. Автоотправка не запрашивалась."
      : "CLB-RESULT вставлен в исходный разговор, но не отправлен.";
    return;
  }

  const sendCheck = await ensureSourceTabActive();
  if (!(await ClbAutoSendGuard.claim(blockIds))) {
    statusElement.textContent = "Отправка остановлена защитой от повторной отправки.";
    return;
  }
  await clickSend(sendCheck.tabId, resultText, sourceTabContext.conversationKey);
  statusElement.textContent = "Кнопка Send нажата в исходном разговоре.";
}

const RESPONSE_STATUSES = new Set(["COMPLETED", "WAITING_APPROVAL", "REJECTED", "FAILED"]);
const RESPONSE_DECISIONS = new Set(["AUTO_ALLOW", "REQUIRE_APPROVAL", "DENY"]);

const activationButton = document.getElementById("activate-local-bridge");
const pingButton = document.getElementById("ping");
const systemStatusButton = document.getElementById("system-status");
const pageReaderButton = document.getElementById("page-reader");
const readExecuteButton = document.getElementById("read-execute");
const readExecuteSendButton = document.getElementById("read-execute-send");
const confirmationPanelElement = document.getElementById("confirmation-panel");
const confirmationMessageElement = document.getElementById("confirmation-message");
const confirmationYesButton = document.getElementById("confirmation-yes");
const confirmationNoButton = document.getElementById("confirmation-no");
const statusElement = document.getElementById("status");
const connectionStatusElement = document.getElementById("connection-status");
const resultElement = document.getElementById("result");
const copyResultButton = document.getElementById("copy-result");
const copyNextPartButton = document.getElementById("copy-next-part");
const partsProgressElement = document.getElementById("parts-progress");
let resultParts = [];
let nextResultPartIndex = 0;
let sourceTabContext = null;
let lastReadStatuses = [];
let workflowInProgress = false;
let pendingConfirmationResolver = null;
const AUTO_SENT_BLOCKS_KEY = "clbpc_auto_sent_block_ids";
const blocksPanelElement = document.getElementById("blocks-panel");
const blocksListElement = document.getElementById("blocks-list");
const actionButtons = [activationButton, pingButton, systemStatusButton, pageReaderButton, readExecuteButton, readExecuteSendButton];

function updateCopyButton() {
  copyResultButton.disabled = !resultElement.textContent.trim();
  copyNextPartButton.disabled = resultParts.length === 0 || nextResultPartIndex >= resultParts.length;
  if (resultParts.length === 0) {
    partsProgressElement.textContent = "";
  } else if (nextResultPartIndex >= resultParts.length) {
    partsProgressElement.textContent = "Все части скопированы (" + resultParts.length + "/" + resultParts.length + ").";
  } else {
    partsProgressElement.textContent = "Готово частей: " + nextResultPartIndex + "/" + resultParts.length +
      ". Следующая: " + (nextResultPartIndex + 1) + "/" + resultParts.length + ".";
  }
}

function prepareResultParts(resultBlock) {
  const chars = Array.from(resultBlock);
  const payloadChunkSize = 7_000;
  const total = Math.ceil(chars.length / payloadChunkSize);
  const parts = [];
  for (let index = 0; index < total; index += 1) {
    const payload = chars.slice(index * payloadChunkSize, (index + 1) * payloadChunkSize).join("");
    const header = "CLBPC-OUTPUT-PART | " + (index + 1) + "/" + total;
    const prefix = index === 0
      ? COMPOSER_OVERFLOW_INSTRUCTION + "\n\n" + header + "\n"
      : header + "\n";
    const part = prefix + payload;
    if (Array.from(part).length > COMPOSER_INSERTION_MAX_CHARS) {
      throw new Error("Внутренняя ошибка: часть вывода превышает лимит 8 000 символов");
    }
    parts.push(part);
  }
  return parts;
}

async function copyNextResultPart() {
  if (nextResultPartIndex >= resultParts.length) return;
  const part = resultParts[nextResultPartIndex];
  try {
    await navigator.clipboard.writeText(part);
    nextResultPartIndex += 1;
    updateCopyButton();
    statusElement.textContent = "Скопирована часть " + nextResultPartIndex + "/" + resultParts.length +
      ". Вставь её в composer вместо предыдущего текста и отправь вручную.";
  } catch (error) {
    statusElement.textContent = "Не удалось скопировать часть. Разрешение буфера обмена не получено.";
  }
}

function setActionButtonsDisabled(disabled) {
  actionButtons.forEach((item) => { item.disabled = disabled; });
  blocksListElement.querySelectorAll("button").forEach((item) => {
    item.disabled = disabled;
  });
}

function setConnectionStatus(connected) {
  connectionStatusElement.textContent = connected ? "Подключено" : "Не подключено";
  connectionStatusElement.classList.toggle("connected", connected);
  connectionStatusElement.classList.toggle("disconnected", !connected);
}

function showNativeConnectionError(error) {
  const message = String(error?.message || error || "");
  return /native host|native messaging|cannot connect|disconnected|timed out/i.test(message);
}

async function copyResultToClipboard() {
  const value = resultElement.textContent;
  if (!value.trim()) return;
  try {
    await navigator.clipboard.writeText(value);
    statusElement.textContent = "Сообщение скопировано в буфер обмена";
  } catch (error) {
    statusElement.textContent = "Не удалось скопировать сообщение";
    // Keep the original result visible so it can still be selected manually.
  }
}

function createRequest(operation, target = {}, args = {}) {
  return {
    protocol: "clb/1",
    type: "REQUEST",
    request_id: crypto.randomUUID(),
    operation,
    target,
    arguments: args
  };
}

function validateResponse(response, requestId) {
  if (!response || typeof response !== "object" ||
      response.protocol !== "clb/1" || response.type !== "RESPONSE") {
    throw new Error("Native host returned an invalid CLB response envelope");
  }
  if (response.request_id !== requestId) {
    throw new Error("Native host response request_id mismatch");
  }
  if (!RESPONSE_STATUSES.has(response.status) ||
      !RESPONSE_DECISIONS.has(response.decision)) {
    throw new Error("Native host returned an invalid status or policy decision");
  }
  if (!Object.prototype.hasOwnProperty.call(response, "result") ||
      !Object.prototype.hasOwnProperty.call(response, "error")) {
    throw new Error("Native host response is missing result or error");
  }
  if (response.error !== null &&
      (typeof response.error !== "object" ||
       typeof response.error.code !== "string" ||
       typeof response.error.message !== "string")) {
    throw new Error("Native host returned an invalid error object");
  }
  return response;
}

// Transport accepts a complete CLB request; it does not choose or authorize operations.
function sendNativeRequest(request, timeoutMs = NATIVE_TIMEOUT_MS) {
  if (!request || request.protocol !== "clb/1" || request.type !== "REQUEST" ||
      typeof request.request_id !== "string" || typeof request.operation !== "string" ||
      !request.target || typeof request.target !== "object" || Array.isArray(request.target) ||
      !request.arguments || typeof request.arguments !== "object" || Array.isArray(request.arguments)) {
    return Promise.reject(new Error("Invalid CLB request envelope"));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;

    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (error) {
      reject(new Error("Cannot connect to Native Messaging host: " + error.message));
      return;
    }

    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        port.disconnect();
      } catch (_) {
        // The port may already be disconnected.
      }
      callback(value);
    };

    port.onMessage.addListener((response) => {
      try {
        finish(resolve, validateResponse(response, request.request_id));
      } catch (error) {
        finish(reject, error);
      }
    });

    port.onDisconnect.addListener(() => {
      const detail = chrome.runtime.lastError?.message || "Native host disconnected without a response";
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(detail));
      }
    });

    timer = setTimeout(() => {
      finish(reject, new Error("Native host request timed out after " + timeoutMs + " ms"));
    }, timeoutMs);

    try {
      port.postMessage(request);
    } catch (error) {
      finish(reject, new Error("Cannot send request to Native Messaging host: " + error.message));
    }
  });
}

async function activateLocalBridgePc() {
  setActionButtonsDisabled(true);
  statusElement.textContent = "LocalBridge PC: выполняю предварительную проверку PING…";
  try {
    const pingRequest = createRequest("PING");
    const pingResponse = await sendNativeRequest(pingRequest);
    setConnectionStatus(true);
    if (pingResponse.status !== "COMPLETED" ||
        pingResponse.decision !== "AUTO_ALLOW" ||
        pingResponse.result?.pong !== true ||
        pingResponse.error !== null) {
      throw new Error("Проверка PING не пройдена. Активация остановлена, сообщение не отправлено. Ответ: " +
        JSON.stringify({
          status: pingResponse.status,
          decision: pingResponse.decision,
          result: pingResponse.result,
          error: pingResponse.error
        }));
    }
    const activationMessage = createLocalBridgeActivationMessage();
    statusElement.textContent = "PING — Ок. Проверяю текущий разговор ChatGPT…";
    const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
    if(!tab?.id||!tab.url)throw new Error("Не удалось определить активную вкладку. Ничего не отправлено.");
    const conversationKey=getConversationKeyFromUrl(tab.url);
    if(conversationKey==="new-chat")throw new Error("Открой существующий разговор ChatGPT с адресом /c/… и повтори. Новый чат не будет создан.");
    const currentTab=await chrome.tabs.get(tab.id);
    if(!currentTab?.active||currentTab.url!==tab.url||getConversationKeyFromUrl(currentTab.url)!==conversationKey) {
      throw new Error("Активная вкладка или разговор изменились. Ничего не отправлено.");
    }
    const injected=await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:sendActivationMessageInCurrentChat,args:[activationMessage,conversationKey]
    });
    const outcome=injected?.[0]?.result;
    if(!outcome?.sent||outcome.conversationKey!==conversationKey)throw new Error(outcome?.reason||"Не удалось подтвердить отправку в текущий разговор.");
    statusElement.textContent="Инструкция LocalBridge PC отправлена в текущий разговор. Новые чаты и вкладки не открывались.";
  } catch(error) {
    statusElement.textContent="Активация LocalBridge PC остановлена: "+String(error?.message||error);
  } finally {setActionButtonsDisabled(false);}
}

async function runOperation(operation) {
  setActionButtonsDisabled(true);
  statusElement.textContent = operation + " running…";
  resultElement.textContent = "";
  resultParts = [];
  nextResultPartIndex = 0;
  updateCopyButton();

  try {
    const request = createRequest(operation);
    const response = await sendNativeRequest(request);
    setConnectionStatus(true);
    const successful = response.status === "COMPLETED" &&
      (operation !== "PING" || response.result?.pong === true);

    statusElement.textContent = successful
      ? operation + " successful"
      : operation + " returned: " + response.status;
    resultElement.textContent = JSON.stringify(response, null, 2);
    updateCopyButton();
  } catch (error) {
    if (showNativeConnectionError(error)) setConnectionStatus(false);
    statusElement.textContent = operation + " failed";
    resultElement.textContent = error.message;
    updateCopyButton();
  } finally {
    setActionButtonsDisabled(false);
  }
}

// This function is serialized by chrome.scripting and runs in the ChatGPT page.
// It returns only marked code-block text plus non-sensitive extraction counters.
function extractMarkedBlocksFromPage() {
  // Keep the original, proven code-node discovery. ChatGPT's message-role
  // attribute is not stable across all page layouts / deployments.
  const allCodeBlocks = Array.from(document.querySelectorAll("code"));
  const candidateCodeBlocks = allCodeBlocks.filter((element) =>
    element.matches("code.text-size-code") ||
    (element.textContent || "").includes("CLB-CODE-BEGIN") ||
    (element.textContent || "").includes("CLB-CODE-END")
  );

  const hasMarker = (element) => {
    const value = element.textContent || "";
    return value.includes("CLB-CODE-BEGIN") || value.includes("CLB-CODE-END");
  };
  const markedCodeBlocks = candidateCodeBlocks.filter(hasMarker);

  // Prefer a conversation-turn wrapper when present. The role attribute
  // selector used previously is intentionally not required.
  const findTurnContainer = (element) => {
    let current = element.parentElement;
    while (current && current !== document.body) {
      const testId = current.getAttribute("data-testid") || "";
      const turn = current.getAttribute("data-turn") || "";
      if (/^conversation-turn-/.test(testId) || turn === "assistant") {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  };

  const turnContainers = markedCodeBlocks.map(findTurnContainer);
  const getAncestorPath = (element) => {
    const path = [];
    let current = element;
    for (let depth = 0; current && current !== document.body && depth < 40; depth += 1) {
      path.push(current);
      current = current.parentElement;
    }
    return path;
  };
  const ancestorPaths = markedCodeBlocks.map(getAncestorPath);

  // When ChatGPT omits explicit turn attributes, group blocks by their
  // nearest common ancestor only when it is close to both blocks in the DOM.
  // In the observed ChatGPT layout, blocks in one assistant response meet
  // at distance 9, while blocks in different responses meet much higher up
  // (distance 24). Keep this conservative and leave isolated blocks alone.
  const SAME_MESSAGE_ANCESTOR_DISTANCE_LIMIT = 12;
  const parents = markedCodeBlocks.map((_, index) => index);
  const findRoot = (index) => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  const joinGroups = (a, b) => {
    const rootA = findRoot(a);
    const rootB = findRoot(b);
    if (rootA !== rootB) parents[rootB] = rootA;
  };

  for (let a = 0; a < markedCodeBlocks.length; a += 1) {
    for (let b = a + 1; b < markedCodeBlocks.length; b += 1) {
      const containerA = turnContainers[a];
      const containerB = turnContainers[b];
      if (containerA || containerB) {
        if (containerA && containerA === containerB) joinGroups(a, b);
        continue;
      }

      const pathA = ancestorPaths[a];
      const pathB = ancestorPaths[b];
      const commonAncestor = pathA.find((node) => pathB.includes(node));
      if (!commonAncestor) continue;
      const distanceA = pathA.indexOf(commonAncestor);
      const distanceB = pathB.indexOf(commonAncestor);
      if (distanceA > SAME_MESSAGE_ANCESTOR_DISTANCE_LIMIT ||
          distanceB > SAME_MESSAGE_ANCESTOR_DISTANCE_LIMIT) continue;

      const branchA = pathA[distanceA - 1];
      const branchB = pathB[distanceB - 1];
      if (!branchA || !branchB || branchA === branchB) continue;
      joinGroups(a, b);
    }
  }

  const groupsByRoot = new Map();
  for (let index = 0; index < markedCodeBlocks.length; index += 1) {
    const root = findRoot(index);
    let group = groupsByRoot.get(root);
    if (!group) {
      group = { container: turnContainers[index], elements: [], firstIndex: index, lastIndex: index };
      groupsByRoot.set(root, group);
    }
    group.elements.push(markedCodeBlocks[index]);
    group.lastIndex = index;
  }
  const groups = Array.from(groupsByRoot.values()).sort((a, b) => a.lastIndex - b.lastIndex);

  const selectedGroup = groups.length ? groups[groups.length - 1] : null;
  const marked = selectedGroup
    ? selectedGroup.elements.map((element) => element.textContent || "")
    : [];
  const pageText = marked.join("\n");
  if (pageText.length > 60000) {
    throw new Error("Marked code blocks exceed the 60000-character transfer limit");
  }

  const describeElement = (element) => {
    const attributes = {};
    for (const name of ["data-testid", "data-message-author-role", "data-message-id", "data-turn", "role"]) {
      const value = element.getAttribute(name);
      if (value) attributes[name] = value;
    }
    return {
      tag: element.tagName.toLowerCase(),
      className: typeof element.className === "string" ? element.className.slice(0, 180) : "",
      attributes
    };
  };
  const getMarkerId = (element) => {
    const match = (element.textContent || "").match(/CLB-CODE-BEGIN\s*\|\s*(CLB-[0-9a-f-]{36})/i);
    return match ? match[1] : null;
  };
  const markerIds = markedCodeBlocks.map(getMarkerId);
  const selectedMarkerIds = selectedGroup ? selectedGroup.elements.map(getMarkerId) : [];
  const conversationMatch = location.pathname.match(/\/c\/([^/]+)/);
  if (!conversationMatch) throw new Error("Page Reader требует открытый разговор с идентификатором /c/…");
  const conversationKey = "conversation:" + decodeURIComponent(conversationMatch[1]);
  const activityNodes = Array.from(document.querySelectorAll(
    '[data-testid^="conversation-turn-"], [data-message-id]'
  ));
  const activity = activityNodes.map((element) => [
    element.getAttribute("data-testid") || "",
    element.getAttribute("data-message-id") || "",
    element.getAttribute("data-turn") || "",
    element.getAttribute("data-message-author-role") || "",
    (element.innerText || element.textContent || "").length
  ]);
  const mainClone = document.querySelector("main")?.cloneNode(true);
  if (mainClone) {
    mainClone.querySelectorAll(
      '#prompt-textarea, [data-testid="prompt-textarea"], [contenteditable="true"][role="textbox"], textarea'
    ).forEach((element) => {
      const form = element.closest("form");
      (form || element).remove();
    });
  }
  const conversationText = mainClone?.textContent || "";
  let conversationHash = 2166136261;
  for (let index = 0; index < conversationText.length; index += 1) {
    conversationHash ^= conversationText.charCodeAt(index);
    conversationHash = Math.imul(conversationHash, 16777619);
  }
  const activityFingerprint = JSON.stringify({
    nodes: activity,
    conversationTextLength: conversationText.length,
    conversationTextHash: (conversationHash >>> 0).toString(16)
  });
  const domChains = ancestorPaths.map((path) => path.map((element) => {
    const description = describeElement(element);
    description.childElementCount = element.childElementCount;
    return description;
  }));

  // Compare marked blocks without collecting any surrounding message text.
  // The nearest common ancestor and the direct-child branches show whether
  // separate blocks sit in separate message containers or one shared wrapper.
  const pairwiseCommonAncestors = [];
  for (let a = 0; a < markedCodeBlocks.length; a += 1) {
    for (let b = a + 1; b < markedCodeBlocks.length; b += 1) {
      const pathA = ancestorPaths[a];
      const pathB = ancestorPaths[b];
      const commonAncestor = pathA.find((node) => pathB.includes(node));
      if (!commonAncestor) continue;

      const branchFor = (path) => {
        const nodeBelowAncestor = path[path.indexOf(commonAncestor) - 1];
        if (!nodeBelowAncestor) return null;
        return Array.from(commonAncestor.children).indexOf(nodeBelowAncestor);
      };
      const branchA = branchFor(pathA);
      const branchB = branchFor(pathB);
      const branchGroups = new Map();

      markedCodeBlocks.forEach((block, index) => {
        if (block !== commonAncestor && !commonAncestor.contains(block)) return;
        const path = ancestorPaths[index];
        const branch = branchFor(path);
        if (branch === null || branch < 0) return;
        if (!branchGroups.has(branch)) branchGroups.set(branch, []);
        branchGroups.get(branch).push(markerIds[index]);
      });

      const ancestorDescription = describeElement(commonAncestor);
      ancestorDescription.childElementCount = commonAncestor.childElementCount;
      pairwiseCommonAncestors.push({
        markerA: markerIds[a],
        markerB: markerIds[b],
        nearestCommonAncestor: ancestorDescription,
        distanceFromBlockA: pathA.indexOf(commonAncestor),
        distanceFromBlockB: pathB.indexOf(commonAncestor),
        branchA,
        branchB,
        markersByDirectChild: Array.from(branchGroups.entries()).map(([childIndex, ids]) => ({
          childIndex,
          markerIds: ids
        }))
      });
    }
  }

  return {
    pageText,
    conversation: { conversationKey, activityFingerprint },
    diagnostics: {
      assistantMessages: document.querySelectorAll('[data-message-author-role="assistant"]').length,
      assistantCodeBlocks: candidateCodeBlocks.length,
      assistantMarkedCodeBlocks: marked.length,
      totalCodeBlocks: allCodeBlocks.length,
      selectedAssistantTurn: selectedGroup ? groups.length : null,
      ignoredOlderMarkedTurns: Math.max(0, groups.length - 1),
      turnContainerFound: Boolean(selectedGroup && selectedGroup.container),
      groupingStrategy: markedCodeBlocks.length === 0
        ? "none"
        : (turnContainers.some(Boolean) ? "turn-container-plus-nearby-ancestor" : "nearby-common-ancestor"),
      sameMessageAncestorDistanceLimit: SAME_MESSAGE_ANCESTOR_DISTANCE_LIMIT,
      selectedMarkerIds,
      allMarkedMarkerIds: markerIds,
      markedBlockDomChains: domChains,
      pairwiseCommonAncestors
    }
  };
}

function renderCodeBlocks(statuses) {
  blocksListElement.replaceChildren();

  const blocks = Array.isArray(statuses) ? statuses : [];
  if (blocks.length === 0) {
    blocksPanelElement.hidden = true;
    return;
  }

  blocksPanelElement.hidden = false;

  blocks.forEach((block) => {
    if (!block || typeof block.block_id !== "string") return;

    const item = document.createElement("div");
    item.className = "block-item";

    const id = document.createElement("p");
    id.className = "block-id";
    id.textContent = block.block_id;

    const state = document.createElement("p");
    state.className = "block-state";
    state.textContent = "Статус: " + String(block.status || "UNKNOWN");

    item.append(id, state);

    if (block.status === "NEW" || block.status === "ALREADY_SEEN") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "execute-action";
      button.textContent = "Выполнить";
      button.addEventListener("click", () => executeCodeBlock(block.block_id));
      item.append(button);
    }

    blocksListElement.append(item);
  });

  if (blocksListElement.childElementCount === 0) {
    blocksPanelElement.hidden = true;
  }
}

async function executeCodeBlock(blockId) {
  setActionButtonsDisabled(true);
  statusElement.textContent = "Executor: выполнение блока…";
  resultElement.textContent = "";
  resultParts = [];
  nextResultPartIndex = 0;
  updateCopyButton();

  try {
    // The source tab and conversation were captured by Page Reader. The user
    // may switch tabs while Bash runs; we return to the original tab only
    // immediately before touching its composer.
    if (!sourceTabContext) {
      throw new Error("Сначала выполни «Прочитать блоки» в нужном разговоре");
    }
    const request = createRequest(
      "EXECUTE_CODE_BLOCK",
      {},
      { block_id: blockId }
    );

    const response = await sendNativeRequest(request, EXECUTOR_TIMEOUT_MS);
    setConnectionStatus(true);

    const execution = response.result || {};

    if (response.status === "COMPLETED") {
      if (execution.timed_out) {
        statusElement.textContent = "Executor: превышено время выполнения";
      } else if (execution.exit_code === 0) {
        statusElement.textContent = "Executor: выполнение успешно";
      } else {
        statusElement.textContent =
          "Executor: завершено с кодом " + String(execution.exit_code);
      }
    } else {
      statusElement.textContent = "Executor: " + response.status;
    }

    const resultBlock = createClbResultBlock(response);
    resultElement.textContent = resultBlock;
    resultParts = [];
    nextResultPartIndex = 0;

    // Keep the full result in the Side Panel. Insert it into ChatGPT only
    // when it fits the agreed character threshold; otherwise insert a clear
    // instruction explaining how the user can provide the output in chunks.
    const resultCharacterCount = Array.from(resultBlock).length;
    const exceedsComposerLimit = resultCharacterCount > COMPOSER_INSERTION_MAX_CHARS;
    if (exceedsComposerLimit) resultParts = prepareResultParts(resultBlock);
    updateCopyButton();
    const composerText = exceedsComposerLimit
      ? COMPOSER_OVERFLOW_INSTRUCTION
      : resultBlock;

    try {
      let sourceCheck = await ensureSourceTabActive();
      const recovered = await recoverFromFullContext(sourceCheck.tabId);
      if (recovered) sourceCheck = await ensureSourceTabActive();
      const insertion = await insertResultIntoChatGPTComposer(sourceCheck.tabId, composerText);
      if (exceedsComposerLimit) {
        statusElement.textContent += " — вывод превышает 8 000 символов (" +
          resultCharacterCount + "); в поле сообщения вставлена инструкция, полный результат оставлен в Side Panel";
      } else {
        statusElement.textContent += " — CLB-RESULT вставлен и проверен в поле сообщения (не отправлен, " +
          insertion.kind + ", длина " + insertion.afterLength + ")";
      }
    } catch (insertError) {
      statusElement.textContent += " — результат не вставлен: " + insertError.message;
    }
  } catch (error) {
    if (showNativeConnectionError(error)) setConnectionStatus(false);
    statusElement.textContent = "Executor: ошибка выполнения";
    resultElement.textContent = error.message;
    updateCopyButton();
  } finally {
    setActionButtonsDisabled(false);
  }
}

async function runPageReader(options = {}) {
  // Preserve a prepared result so a diagnostic Page Reader run cannot destroy
  // the remaining manual-transfer queue after an interrupted auto-transfer.
  const preservePreparedResult = resultParts.length > 0;
  // In Side Panel context, resolve the active tab in the last-focused browser window.
  setActionButtonsDisabled(true);
  blocksListElement.replaceChildren();
  blocksPanelElement.hidden = true;
  sourceTabContext = null;
  lastReadStatuses = [];
  statusElement.textContent = "Page Reader: проверка вкладки…";
  if (!preservePreparedResult) {
    resultElement.textContent = "";
    resultParts = [];
    nextResultPartIndex = 0;
  }
  updateCopyButton();

  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url) {
      throw new Error("Не удалось определить активную вкладку");
    }

    const parsedUrl = new URL(tab.url);
    const allowedHosts = new Set(["chatgpt.com", "chat.openai.com"]);
    if (parsedUrl.protocol !== "https:" || !allowedHosts.has(parsedUrl.hostname)) {
      throw new Error("Page Reader разрешён только на https://chatgpt.com или https://chat.openai.com");
    }

    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractMarkedBlocksFromPage
    });
    const extraction = injected?.[0]?.result;
    if (!extraction || typeof extraction.pageText !== "string" ||
        !extraction.conversation || typeof extraction.conversation.conversationKey !== "string" ||
        typeof extraction.conversation.activityFingerprint !== "string" ||
        !extraction.diagnostics || typeof extraction.diagnostics !== "object") {
      throw new Error("Не удалось получить результаты диагностики DOM");
    }
    const pageText = extraction.pageText;
    if (!pageText) {
      statusElement.textContent = "Page Reader: блоки не найдены";
      if (!preservePreparedResult) {
        resultElement.textContent = JSON.stringify({
          message: "Маркерные блоки в сообщениях ассистента не обнаружены. Ниже — счётчики DOM; содержимое сообщений не передаётся.",
          ...extraction.diagnostics
        }, null, 2);
      }
      updateCopyButton();
      return;
    }

    const request = createRequest("PROCESS_CODE_BLOCK_PAGE", {}, { page_text: pageText });
    if (new TextEncoder().encode(JSON.stringify(request)).length > 60_000) {
      throw new Error("Запрос с CLB-блоками превышает безопасный лимит передачи 60000 байт");
    }
    const response = await sendNativeRequest(request);
    setConnectionStatus(true);
    if (response.status !== "COMPLETED" || response.decision !== "AUTO_ALLOW") {
      throw new Error(response.error?.message || "CLB отклонил обработку блока: " + response.status);
    }

    const result = response.result || {};
    sourceTabContext = {
      tabId: tab.id,
      conversationKey: extraction.conversation.conversationKey,
      activityFingerprint: extraction.conversation.activityFingerprint
    };
    lastReadStatuses = Array.isArray(result.statuses) ? result.statuses : [];
    renderCodeBlocks(result.statuses);
    statusElement.textContent = "Page Reader: CLB обработал " + (result.count ?? 0) + " блок(ов)";
    // Deliberately show metadata only; never echo code into the popup.
    if (!preservePreparedResult) {
      resultElement.textContent = JSON.stringify({
        status: response.status,
        decision: response.decision,
        count: result.count,
        new: result.new,
        already_seen: result.already_seen,
        conflicts: result.conflicts,
        block_ids: result.block_ids,
        statuses: result.statuses,
        extraction_diagnostics: extraction.diagnostics
      }, null, 2);
    }
    updateCopyButton();
  } catch (error) {
    if (showNativeConnectionError(error)) setConnectionStatus(false);
    statusElement.textContent = "Page Reader failed";
    if (!preservePreparedResult) resultElement.textContent = error.message;
    updateCopyButton();
  } finally {
    if (!options.keepDisabled) setActionButtonsDisabled(false);
  }
}

async function runCombinedWorkflow(autoSend) {
  if (workflowInProgress) return;
  workflowInProgress = true;
  setActionButtonsDisabled(true);
  try {
    await runPageReader({ keepDisabled: true });
    if (!sourceTabContext) return;

    const eligible = lastReadStatuses.filter((block) =>
      block && typeof block.block_id === "string" &&
      (block.status === "NEW" || block.status === "ALREADY_SEEN")
    );
    const uniqueBlocks = Array.from(new Map(eligible.map((block) => [block.block_id, block])).values());
    if (uniqueBlocks.length === 0) {
      statusElement.textContent = "Нет блоков со статусом NEW или ALREADY_SEEN для выполнения.";
      return;
    }

    resultElement.textContent = "";
    resultParts = [];
    nextResultPartIndex = 0;
    updateCopyButton();
    const resultBlocks = [];
    const blockIds = [];
    let technicalFailure = false;

    for (let index = 0; index < uniqueBlocks.length; index += 1) {
      const block = uniqueBlocks[index];
      statusElement.textContent = "Выполнение блока " + (index + 1) + "/" + uniqueBlocks.length + "…";
      blockIds.push(block.block_id);
      let response;
      try {
        const request = createRequest("EXECUTE_CODE_BLOCK", {}, { block_id: block.block_id });
        response = await sendNativeRequest(request, EXECUTOR_TIMEOUT_MS);
        setConnectionStatus(true);
      } catch (error) {
        resultBlocks.push("CLB execution transport error: " + String(error?.message || error));
        technicalFailure = true;
        if (showNativeConnectionError(error)) setConnectionStatus(false);
        break;
      }

      resultBlocks.push(createClbResultBlock(response));
      const execution = response.result || {};
      if (response.status !== "COMPLETED" ||
          response.decision !== "AUTO_ALLOW" ||
          response.error !== null ||
          execution.timed_out === true ||
          !Number.isInteger(execution.exit_code)) {
        technicalFailure = true;
        break;
      }
    }

    const combinedResult = resultBlocks.join("\n\n");
    resultElement.textContent = combinedResult;
    updateCopyButton();

    if (autoSend && technicalFailure) {
      await insertAndMaybeSendResult(combinedResult, false, blockIds);
      statusElement.textContent += " Автоотправка отключена из-за тайм-аута или технической ошибки; результат не отправлен.";
      return;
    }

    await insertAndMaybeSendResult(combinedResult, autoSend, blockIds);
  } catch (error) {
    if (showNativeConnectionError(error)) setConnectionStatus(false);
    statusElement.textContent = "Комбинированный сценарий остановлен: " + String(error?.message || error);
  } finally {
    workflowInProgress = false;
    setActionButtonsDisabled(false);
  }
}

activationButton.addEventListener("click", () => activateLocalBridgePc());
pingButton.addEventListener("click", () => runOperation("PING"));
systemStatusButton.addEventListener("click", () => runOperation("SYSTEM_STATUS"));
pageReaderButton.addEventListener("click", () => runPageReader());
readExecuteButton.addEventListener("click", () => runCombinedWorkflow(false));
readExecuteSendButton.addEventListener("click", () => runCombinedWorkflow(true));
confirmationYesButton.addEventListener("click", () => resolveConfirmation(true));
confirmationNoButton.addEventListener("click", () => resolveConfirmation(false));
copyResultButton.addEventListener("click", copyResultToClipboard);
copyNextPartButton.addEventListener("click", copyNextResultPart);
