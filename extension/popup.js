const pingButton = document.getElementById("ping");
const statusElement = document.getElementById("status");
const resultElement = document.getElementById("result");

pingButton.addEventListener("click", async () => {
  pingButton.disabled = true;
  statusElement.textContent = "Connecting…";
  resultElement.textContent = "";

  try {
    const result = await chrome.runtime.sendMessage({ type: "CLB_PING" });
    if (!result || !result.ok) {
      throw new Error(result?.error || "Unknown extension error");
    }

    const response = result.response;
    if (response.status !== "COMPLETED" || response.result?.pong !== true) {
      statusElement.textContent = "Host responded, but PING was not successful";
    } else {
      statusElement.textContent = "PING successful";
    }
    resultElement.textContent = JSON.stringify(response, null, 2);
  } catch (error) {
    statusElement.textContent = "Connection failed";
    resultElement.textContent = error.message;
  } finally {
    pingButton.disabled = false;
  }
});
