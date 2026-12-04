const NATIVE_HOST_NAME = "com.clbpc.native_host";
const NATIVE_TIMEOUT_MS = 15_000;

const pingButton = document.getElementById("ping");
const systemStatusButton = document.getElementById("system-status");
const statusElement = document.getElementById("status");
const resultElement = document.getElementById("result");
const actionButtons = [pingButton, systemStatusButton];

function sendNativeRequest(operation) {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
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
      if (!response || response.type !== "RESPONSE") {
        finish(reject, new Error("Native host returned an invalid response"));
        return;
      }
      if (response.request_id !== requestId) {
        finish(reject, new Error("Native host response request_id mismatch"));
        return;
      }
      finish(resolve, response);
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
      port.postMessage({
        protocol: "clb/1",
        type: "REQUEST",
        request_id: requestId,
        operation,
        target: {},
        arguments: {}
      });
    } catch (error) {
      finish(reject, new Error("Cannot send request to Native Messaging host: " + error.message));
    }
  });
}

async function runOperation(operation, button) {
  actionButtons.forEach((item) => { item.disabled = true; });
  statusElement.textContent = operation + " running…";
  resultElement.textContent = "";

  try {
    const response = await sendNativeRequest(operation);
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

pingButton.addEventListener("click", () => runOperation("PING", pingButton));
systemStatusButton.addEventListener("click", () => runOperation("SYSTEM_STATUS", systemStatusButton));
