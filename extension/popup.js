const NATIVE_HOST_NAME = "com.clbpc.native_host";
const NATIVE_TIMEOUT_MS = 15_000;

const RESPONSE_STATUSES = new Set(["COMPLETED", "WAITING_APPROVAL", "REJECTED", "FAILED"]);
const RESPONSE_DECISIONS = new Set(["AUTO_ALLOW", "REQUIRE_APPROVAL", "DENY"]);

const pingButton = document.getElementById("ping");
const systemStatusButton = document.getElementById("system-status");
const pageReaderButton = document.getElementById("page-reader");
const statusElement = document.getElementById("status");
const connectionStatusElement = document.getElementById("connection-status");
const resultElement = document.getElementById("result");
const copyResultButton = document.getElementById("copy-result");
const actionButtons = [pingButton, systemStatusButton, pageReaderButton];

function updateCopyButton() {
  copyResultButton.disabled = !resultElement.textContent.trim();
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
function sendNativeRequest(request) {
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
      finish(reject, new Error("Native host request timed out after 15 seconds"));
    }, NATIVE_TIMEOUT_MS);

    try {
      port.postMessage(request);
    } catch (error) {
      finish(reject, new Error("Cannot send request to Native Messaging host: " + error.message));
    }
  });
}

async function runOperation(operation) {
  actionButtons.forEach((item) => { item.disabled = true; });
  statusElement.textContent = operation + " running…";
  resultElement.textContent = "";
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
    actionButtons.forEach((item) => { item.disabled = false; });
  }
}

// This function is serialized by chrome.scripting and runs in the ChatGPT page.
// It returns only marked code-block text plus non-sensitive extraction counters.
function extractMarkedBlocksFromPage() {
  const assistantMessages = Array.from(
    document.querySelectorAll('[data-message-author-role="assistant"]')
  );
  // ChatGPT's current code renderer may use a standalone <code> element
  // inside nested <div>s rather than the traditional <pre><code> structure.
  const allCodeBlocks = Array.from(document.querySelectorAll("code"));
  const allPreformatted = Array.from(document.querySelectorAll("pre"));
  const hasMarker = (element) => {
    const value = element.textContent || "";
    return value.includes("CLB-CODE-BEGIN") || value.includes("CLB-CODE-END");
  };
  const markedCodeBlocks = allCodeBlocks.filter(hasMarker);
  const markedPreformatted = allPreformatted.filter(hasMarker);
  const markedElements = Array.from(document.querySelectorAll("body *"))
    .filter((element) => element.children.length === 0 && hasMarker(element));

  // Return structural metadata only, never text or HTML content.
  const describeAncestors = (element) => {
    const chain = [];
    let current = element;
    while (current && current !== document.body && chain.length < 30) {
      const attributes = {};
      for (const name of [
        "role",
        "data-testid",
        "data-message-author-role",
        "data-message-id",
        "data-turn-id",
        "data-turn",
        "data-author"
      ]) {
        const value = current.getAttribute?.(name);
        if (value) attributes[name] = value.slice(0, 120);
      }
      chain.push({
        tag: current.tagName?.toLowerCase() || "unknown",
        attributes,
        classes: typeof current.className === "string"
          ? current.className.trim().split(" ").filter(Boolean).slice(0, 8)
          : []
      });
      current = current.parentElement;
    }
    return chain;
  };
  const markedBlockAncestors = (markedCodeBlocks[0] || markedPreformatted[0])
    ? describeAncestors(markedCodeBlocks[0] || markedPreformatted[0])
    : [];

  // Inspect only the structural neighborhood around the likely turn wrapper.
  // No text, HTML, arbitrary attributes, or message contents are collected.
  const describeNode = (node) => {
    const attributes = {};
    for (const name of [
      "role",
      "data-testid",
      "data-message-author-role",
      "data-message-id",
      "data-turn-id",
      "data-turn",
      "data-author"
    ]) {
      const value = node.getAttribute?.(name);
      if (value) attributes[name] = value.slice(0, 120);
    }
    const descendants = Array.from(node.querySelectorAll("code"));
    return {
      tag: node.tagName?.toLowerCase() || "unknown",
      attributes,
      classes: typeof node.className === "string"
        ? node.className.trim().split(" ").filter(Boolean).slice(0, 8)
        : [],
      childCount: node.children?.length || 0,
      codeBlockCount: descendants.length,
      containsMarker: hasMarker(node)
    };
  };
  const nearbyStructure = [];
  const markedElement = markedCodeBlocks[0] || markedPreformatted[0];
  if (markedElement) {
    let current = markedElement;
    let depth = 0;
    while (current && current !== document.body && depth < 30) {
      if (depth >= 16 && depth <= 22) {
        nearbyStructure.push({
          depth,
          node: describeNode(current),
          children: Array.from(current.children || []).slice(0, 12).map(describeNode)
        });
      }
      current = current.parentElement;
      depth += 1;
    }
  }

  // Inspect buttons/action controls inside ancestors of the marked code block.
  // This helps identify the assistant action toolbar without collecting message text.
  const describeActionControl = (control) => {
    const attributes = {};
    for (const name of ["aria-label", "title", "data-testid", "role", "type"]) {
      const value = control.getAttribute?.(name);
      if (value) attributes[name] = value.slice(0, 120);
    }
    const parent = control.parentElement;
    const grandparent = parent?.parentElement;
    const describeWrapper = (node) => node ? {
      tag: node.tagName?.toLowerCase() || "unknown",
      attributes: ["data-testid", "role"].reduce((result, name) => {
        const value = node.getAttribute?.(name);
        if (value) result[name] = value.slice(0, 120);
        return result;
      }, {}),
      classes: typeof node.className === "string"
        ? node.className.trim().split(" ").filter(Boolean).slice(0, 8)
        : []
    } : null;
    return {
      tag: control.tagName?.toLowerCase() || "unknown",
      attributes,
      classes: typeof control.className === "string"
        ? control.className.trim().split(" ").filter(Boolean).slice(0, 8)
        : [],
      parent: describeWrapper(parent),
      grandparent: describeWrapper(grandparent)
    };
  };

  const actionControlsByAncestorDepth = [];
  if (markedElement) {
    let current = markedElement;
    let depth = 0;
    while (current && current !== document.body && depth < 30) {
      if (depth >= 12 && depth <= 24) {
        const controls = Array.from(
          current.querySelectorAll('button, [role="button"]')
        );
        const labelledControls = controls.filter((control) =>
          control.hasAttribute("aria-label") ||
          control.hasAttribute("title") ||
          control.hasAttribute("data-testid")
        );
        actionControlsByAncestorDepth.push({
          depth,
          controlCount: controls.length,
          labelledControlCount: labelledControls.length,
          controls: labelledControls.slice(0, 8).map(describeActionControl)
        });
      }
      current = current.parentElement;
      depth += 1;
    }
  }

  // Current ChatGPT DOM places the assistant response and its action toolbar
  // as sibling children of one turn wrapper. The toolbar has the semantic
  // class "turn-action-controls" and an accessible Read aloud button.
  // Require both signals; fail closed if the UI structure changes.
  const belongsToAssistantTurn = (element) => {
    let current = element;
    let depth = 0;
    while (current && current !== document.body && depth < 30) {
      const toolbar = Array.from(current.children || []).find((child) =>
        child.classList?.contains("turn-action-controls")
      );
      if (toolbar) {
        const hasReadAloud = Array.from(
          toolbar.querySelectorAll('button, [role="button"]')
        ).some((control) => {
          const label = (control.getAttribute("aria-label") || "").trim().toLowerCase();
          return label === "прочитать вслух" || label === "read aloud";
        });
        const isInResponseContent = Array.from(current.children || []).some(
          (child) => child !== toolbar && child.contains(element)
        );
        return hasReadAloud && isInResponseContent;
      }
      current = current.parentElement;
      depth += 1;
    }
    return false;
  };

  const assistantTurnCodeBlocks = allCodeBlocks.filter(belongsToAssistantTurn);
  // Match markers on the actual code element, whether or not it is wrapped in <pre>.
  const marked = assistantTurnCodeBlocks.filter(hasMarker)
    .map((element) => element.textContent || "");
  const assistantCodeBlocks = assistantTurnCodeBlocks.length;
  const assistantMarkedCodeBlocks = marked.length;

  const pageText = marked.join("\n");
  if (pageText.length > 60_000) {
    throw new Error("Marked code blocks exceed the 60000-character transfer limit");
  }

  return {
    pageText,
    diagnostics: {
      assistantMessages: assistantMessages.length,
      assistantTurnCodeBlocks: assistantCodeBlocks,
      assistantCodeBlocks,
      assistantMarkedCodeBlocks,
      allCodeBlocks: allCodeBlocks.length,
      markedCodeBlocks: markedCodeBlocks.length,
      markedPreformatted: markedPreformatted.length,
      markedElements: markedElements.length,
      markedBlockAncestors,
      // Describe marker-bearing leaf nodes and their ancestors without collecting text or HTML.
      markedElementStructures: markedElements.slice(0, 5).map((element) => ({
        ancestors: describeAncestors(element)
      })),
      nearbyStructure,
      actionControlsByAncestorDepth
    }
  };
}

async function runPageReader() {
  actionButtons.forEach((item) => { item.disabled = true; });
  statusElement.textContent = "Page Reader: проверка вкладки…";
  resultElement.textContent = "";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
        !extraction.diagnostics || typeof extraction.diagnostics !== "object") {
      throw new Error("Не удалось получить результаты диагностики DOM");
    }
    const pageText = extraction.pageText;
    if (!pageText) {
      statusElement.textContent = "Page Reader: блоки не найдены";
      resultElement.textContent = JSON.stringify({
        message: "Маркерные блоки в сообщениях ассистента не обнаружены. Ниже — счётчики DOM; содержимое сообщений не передаётся.",
        ...extraction.diagnostics
      }, null, 2);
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
    statusElement.textContent = "Page Reader: CLB обработал " + (result.count ?? 0) + " блок(ов)";
    // Deliberately show metadata only; never echo code into the popup.
    resultElement.textContent = JSON.stringify({
      status: response.status,
      decision: response.decision,
      count: result.count,
      new: result.new,
      already_seen: result.already_seen,
      conflicts: result.conflicts,
      block_ids: result.block_ids,
      statuses: result.statuses
    }, null, 2);
    updateCopyButton();
  } catch (error) {
    if (showNativeConnectionError(error)) setConnectionStatus(false);
    statusElement.textContent = "Page Reader failed";
    resultElement.textContent = error.message;
    updateCopyButton();
  } finally {
    actionButtons.forEach((item) => { item.disabled = false; });
  }
}

pingButton.addEventListener("click", () => runOperation("PING"));
systemStatusButton.addEventListener("click", () => runOperation("SYSTEM_STATUS"));
pageReaderButton.addEventListener("click", runPageReader);
copyResultButton.addEventListener("click", copyResultToClipboard);
