const NATIVE_HOST_NAME = "com.clbpc.native_host";
const NATIVE_TIMEOUT_MS = 130_000;

// Open the persistent CLB interface in Chrome's side panel instead of
// the short-lived action popup. The panel remains mounted while the user
// interacts with the ChatGPT page.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error) => {
  console.error("CLB side panel setup failed:", error);
});

function createPingRequest() {
  return {
    protocol: "clb/1",
    type: "REQUEST",
    request_id: crypto.randomUUID(),
    operation: "PING",
    target: {},
    arguments: {}
  };
}

function sendNativeRequest(request) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;

    const finish = (callback, value, port) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (port) {
        try {
          port.disconnect();
        } catch (_) {
          // The port may already be disconnected.
        }
      }
      callback(value);
    };

    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (error) {
      reject(new Error("Cannot connect to Native Messaging host: " + error.message));
      return;
    }

    port.onMessage.addListener((response) => {
      if (!response || response.type !== "RESPONSE") {
        finish(reject, new Error("Native host returned an invalid response"), port);
        return;
      }
      if (response.request_id !== request.request_id) {
        finish(reject, new Error("Native host response request_id mismatch"), port);
        return;
      }
      finish(resolve, response, port);
    });

    port.onDisconnect.addListener(() => {
      const detail = chrome.runtime.lastError?.message || "Native host disconnected";
      finish(reject, new Error(detail));
    });

    timer = setTimeout(() => {
      finish(reject, new Error("Native host request timed out"), port);
    }, NATIVE_TIMEOUT_MS);

    try {
      port.postMessage(request);
    } catch (error) {
      finish(reject, new Error("Cannot send request to Native host: " + error.message), port);
    }
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "CLB_PING") {
    return false;
  }

  const request = createPingRequest();
  sendNativeRequest(request).then(
    (response) => sendResponse({ ok: true, response }),
    (error) => sendResponse({ ok: false, error: error.message })
  );
  return true;
});
