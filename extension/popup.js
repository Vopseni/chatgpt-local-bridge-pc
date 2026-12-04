const NATIVE_HOST_NAME = "com.clbpc.native_host";
const NATIVE_TIMEOUT_MS = 15_000;

const RESPONSE_STATUSES = new Set(["COMPLETED", "WAITING_APPROVAL", "REJECTED", "FAILED"]);
const RESPONSE_DECISIONS = new Set(["AUTO_ALLOW", "REQUIRE_APPROVAL", "DENY"]);

const pingButton = document.getElementById("ping");
const systemStatusButton = document.getElementById("system-status");
const pageReaderButton = document.getElementById("page-reader");
const statusElement = document.getElementById("status");
const resultElement = document.getElementById("result");
const actionButtons = [pingButton, systemStatusButton, pageReaderButton];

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

  try {
    const request = createRequest(operation);
    const response = await sendNativeRequest(request);
    const successful = response.status === "COMPLETED" &&
      (operation !== "PING" || response.result?.pong === true);

    statusElement.textContent = successful
      ? operation + " successful"
      : operation + " returned: " + response.status;
    resultElement.textContent = JSON.stringify(response, null, 2);
  } catch (error) {
    statusElement.textContent = operation + " failed";
    resultElement.textContent = error.message;
  } finally {
    actionButtons.forEach((item) => { item.disabled = false; });
  }
}

// This function is serialized by chrome.scripting and runs in the ChatGPT page.
// It returns only marked code-block text, never the surrounding conversation.
function extractMarkedBlocksFromPage() {
  const assistantMessages = Array.from(
    document.querySelectorAll('[data-message-author-role="assistant"]')
  );
  const marked = [];

  for (const message of assistantMessages) {
    const preferred = Array.from(message.querySelectorAll("pre code"));
    const candidates = preferred.length
      ? preferred
      : Array.from(message.querySelectorAll("pre"));

    for (const element of candidates) {
      const value = element.textContent || "";
      if (value.includes("CLB-CODE-BEGIN") || value.includes("CLB-CODE-END")) {
        marked.push(value);
      }
    }
  }

  const pageText = marked.join("\n");
  if (pageText.length > 60_000) {
    throw new Error("Marked code blocks exceed the 60000-character transfer limit");
  }
  return pageText;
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
    const pageText = injected?.[0]?.result;
    if (typeof pageText !== "string") {
      throw new Error("Не удалось получить текст отмеченных блоков из DOM");
    }
    if (!pageText) {
      statusElement.textContent = "CLB-блоки не найдены";
      resultElement.textContent = "На странице ChatGPT нет блоков с маркерами CLB-CODE-BEGIN / CLB-CODE-END.";
      return;
    }

    const request = createRequest("PROCESS_CODE_BLOCK_PAGE", {}, { page_text: pageText });
    if (new TextEncoder().encode(JSON.stringify(request)).length > 60_000) {
      throw new Error("Запрос с CLB-блоками превышает безопасный лимит передачи 60000 байт");
    }
    const response = await sendNativeRequest(request);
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
      block_ids: result.block_ids
    }, null, 2);
  } catch (error) {
    statusElement.textContent = "Page Reader failed";
    resultElement.textContent = error.message;
  } finally {
    actionButtons.forEach((item) => { item.disabled = false; });
  }
}

pingButton.addEventListener("click", () => runOperation("PING"));
systemStatusButton.addEventListener("click", () => runOperation("SYSTEM_STATUS"));
pageReaderButton.addEventListener("click", runPageReader);
