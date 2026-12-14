# Windows Chrome Native Messaging Host

**Status: PING and SYSTEM_STATUS end-to-end verified on the development Windows 10 + WSL2 machine on 2026-12-04.** The Chrome extension successfully exchanged requests and responses through the Windows launcher, Python host, WSL and the CLB CLI. This verifies these two operations on this machine; it does not mean the project is production-ready or tested on other machines.

## Verified process layout

```text
Chrome extension popup
  → chrome.runtime.connectNative("com.clbpc.native_host")
  → Native Messaging (stdin/stdout frames)
  → clb-native-host.exe (Windows launcher)
  → Windows Python + native_host/host.py
  → wsl.exe --distribution Ubuntu-22.04 --cd <project> --exec <venv-python> -m bridge.cli
  → CLB dispatcher and policy in WSL
  → response returned to the popup
```

The popup currently owns the user-facing workflow and connects directly to Native Messaging for backend requests. The Manifest V3 service worker handles the extension's PING message path; Page Reader extraction and manual code-block execution are currently orchestrated by the popup.

Chrome's Native Messaging manifest `path` must identify the executable host process. The manifest format does not provide an `args` array for passing a Python script and its configuration. Chrome starts the executable in `path` and supplies the calling extension origin as its first command-line argument; on Windows it also supplies `--parent-window=<handle>`. The launcher log recorded `Args count=2`, which is expected.

For that reason, the installer compiles `native_host/windows_launcher.cs` into `%LOCALAPPDATA%\\CLBPC\\clb-native-host.exe`. The launcher:

- checks that Chrome's supplied extension origin matches the extension ID used during installation;
- reads the generated local `host-launcher.txt` file for the fixed Python, host-script, host-config paths and extension ID;
- starts Python with `host.py --config host-config.json`;
- forwards stdin, stdout and stderr as raw bytes, preserving the Native Messaging framing;
- never places request content into command-line arguments and never launches a shell;
- writes diagnostic stage markers to `launcher-debug.log` beside the executable.

The Python host validates the incoming CLB envelope, invokes WSL with a fixed argument array and `shell=False`, and returns the CLI response over Native Messaging.

## Verified PING result

On 2026-12-04, the user clicked **Send PING** in the Chrome extension popup. The popup displayed **PING successful** and returned a response with:

- `protocol: clb/1`
- `type: RESPONSE`
- `status: COMPLETED`
- `decision: AUTO_ALLOW`
- `result.pong: true`
- `error: null`

The launcher diagnostic log for a successful run recorded:

```text
Launcher started. Args count=2
Python process started. PID=<pid>
stdin bytes forwarded=139
stdout bytes forwarded=189
Chrome stdin reached EOF.
Python stdout reached EOF.
Python stderr reached EOF.
Python exited. ExitCode=0
```

This confirms that Chrome launched the executable, the launcher started Python, a request frame was forwarded, a response was returned, and Python exited successfully. A separate manual PowerShell test had also returned the expected `COMPLETED` / `pong: true` response through the launcher and WSL CLI.

## Verified SYSTEM_STATUS result

After the PING check, the user clicked **Get SYSTEM STATUS** in the Chrome extension popup on 2026-12-04. The popup displayed **SYSTEM_STATUS successful** and returned:

```json
{
  "protocol": "clb/1",
  "type": "RESPONSE",
  "request_id": "<request-id>",
  "status": "COMPLETED",
  "decision": "AUTO_ALLOW",
  "result": {
    "platform": "Linux",
    "python": "3.10.12"
  },
  "error": null
}
```

This confirms that a non-PING operation was dispatched and executed by the WSL backend and its response returned through Native Messaging to the popup. The reported platform and Python version describe the WSL execution environment, not Windows.

The verified tests cover PING and SYSTEM_STATUS round trips on the development machine. They do not verify every operation, security boundary, installer portability, or behavior on a clean second machine.

## Verified Diagnostics popup after UI update

On 2026-12-04, the user pulled the popup update, reloaded the unpacked extension in Chrome, expanded **Диагностика**, and ran both diagnostic actions from that section. The popup displayed **SYSTEM_STATUS successful** with `COMPLETED` / `AUTO_ALLOW`, `platform: Linux`, `python: 3.10.12`, followed by **PING successful** with `COMPLETED` / `AUTO_ALLOW` and `result.pong: true`. Both responses had `error: null`. This verifies the updated collapsible Diagnostics UI and both end-to-end paths on the same development machine. It is not a clean-machine or portability test.

## Verified shared JSON transport refactor

After the shared popup transport refactor was pulled on 2026-12-04, the user reloaded the unpacked extension in Chrome and repeated both diagnostic checks. Both succeeded through the refactored `createRequest()` / `sendNativeRequest(request)` path:

- PING: `COMPLETED`, `AUTO_ALLOW`, `result.pong: true`, `error: null`.
- SYSTEM_STATUS: `COMPLETED`, `AUTO_ALLOW`, `result.platform: Linux`, `result.python: 3.10.12`, `error: null`.

The refactor also validates the response envelope, including protocol, response type, matching request ID, allowed status and decision values, and the presence and shape of result/error. The popup still exposes only the two diagnostic actions; this test does not enable arbitrary operations or bypass WSL policy.

The user ran `python -m unittest discover -s tests -v` after pulling the refactor: all 37 tests passed. These are backend/unit tests; they do not replace the Chrome end-to-end checks above.

## Native Messaging protocol and host behavior

- Native Messaging frames use a 4-byte little-endian unsigned length followed by UTF-8 JSON.
- Input frames are limited to 256 KiB; forwarded CLB requests are limited to 65,536 bytes.
- The host requires a JSON object and delegates full CLB protocol validation to `bridge.cli`.
- WSL is invoked with a fixed argument list and `shell=False`; request content is never placed in command-line arguments.
- The WSL distribution, project directory, Python path, and private bridge config path are read from a separate local JSON config.
- The timeout is configurable from 1 to 180 seconds (default template: 125 seconds).
- CLI responses are limited to 200,000 bytes, checked for the `clb/1` response envelope, and correlated with the original `request_id`.
- Native Messaging protocol output is written only to stdout. Host diagnostics go to stderr.
- Host-generated failures use a `REJECTED` / `DENY` response.

Chrome enforces extension-origin access using the Native Messaging manifest's `allowed_origins` list. The launcher independently checks the exact installed extension origin before starting Python.

## Windows per-user installation

The repository includes `scripts/install-native-host.ps1`. It is designed for the current Windows user and does not require administrator privileges. It:

1. Validates the exact 32-character Chrome extension ID.
2. Resolves the WSL user's home directory dynamically in the selected distribution (default: `Ubuntu-22.04`).
3. Checks that the expected repository, virtual-environment Python, private `config/bridge.yaml`, Python host and C# launcher source exist in WSL.
4. Resolves the real Windows CPython executable through `py -3` (not the Microsoft Store alias).
5. Copies `native_host/host.py` and `native_host/windows_launcher.cs` into `%LOCALAPPDATA%\\CLBPC`.
6. Creates the private host configuration and launcher settings locally.
7. Compiles `clb-native-host.exe` with PowerShell `Add-Type`.
8. Writes a Native Messaging manifest whose `path` points to that executable. The manifest contains only the supported fields: `name`, `description`, `path`, `type`, and `allowed_origins`.
9. Registers `com.clbpc.native_host` under the current user's Chrome Native Messaging registry key (`HKCU`).

Run it from WSL after pulling the latest repository changes and loading the unpacked extension in Chrome:

```bash
cd ~/local-bridge-pc
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$PWD/scripts/install-native-host.ps1")" -ExtensionId <your-extension-id>
```

Use the exact extension ID shown by Chrome for the unpacked extension. If Chrome generates a different ID on another machine or after changing the extension identity, rerun the installer with that exact ID.

The installer keeps machine-specific paths and host configuration under `%LOCALAPPDATA%\\CLBPC`; these files must not be committed. It does not change the WSL project configuration, execute arbitrary shell commands from extension messages, or register a host for other Windows users.

After the installer reports success, completely exit and restart Chrome, open the Local Bridge PC extension popup, expand **Диагностика**, and click **Проверить связь (PING)**. A successful round trip must display the CLI response with `status: COMPLETED` and `result.pong: true`.

## Chrome extension

The `extension/` directory contains a Manifest V3 extension with a popup control panel. The popup provides PING and SYSTEM_STATUS diagnostics, an explicit Page Reader action, and a **Выполнить** button for eligible registered code blocks. It connects to `com.clbpc.native_host` using `chrome.runtime.connectNative` for backend requests. The shared transport validates the response protocol/type, matching `request_id`, status, policy decision, and the presence/shape of `result` and `error`.

The Page Reader uses `chrome.scripting.executeScript` for one-shot extraction from eligible assistant-message DOM elements on supported ChatGPT HTTPS origins. The popup sends extracted marked blocks to `PROCESS_CODE_BLOCK_PAGE`. After registration, the user can manually invoke `EXECUTE_CODE_BLOCK` for a selected block. The popup displays the execution response as JSON and attempts to append a formatted CLB-RESULT block to the active ChatGPT composer using a second one-shot script injection. Existing draft text is preserved; the extension does not submit the form or click Send. Live ChatGPT UI compatibility still requires end-to-end verification.

The current manifest permissions are `nativeMessaging`, `clipboardWrite`, `activeTab`, and `scripting`. There are no persistent content scripts or continuous page observers in the current implementation.

## Private host configuration

The installer generates `%LOCALAPPDATA%\\CLBPC\\host-config.json`. Its fields are:

| Field | Meaning |
|---|---|
| `wsl_distribution` | Exact WSL distribution name |
| `wsl_project_dir` | Absolute Linux path to the repository |
| `wsl_python` | Absolute Linux path to the project's virtual-environment Python |
| `wsl_config` | Absolute Linux path to the private `config/bridge.yaml` |
| `timeout_seconds` | Integer from 1 to 180 |

The installer also generates `host-launcher.txt` locally. It contains the four fixed launcher values (Windows Python path, copied host script path, private host config path, and extension ID). Do not commit this file or any generated files under `%LOCALAPPDATA%\\CLBPC`.

The example template is intentionally generic. Do not commit the generated config, Windows manifest, launcher settings, audit data, secrets, or user-specific paths.

## Security and known limitations

- The host is not a security boundary against malware or a compromised Windows user account.
- The host currently has no replay cache or complete interactive approval UI. ChatGPT page integration is present through the Chrome extension's explicitly invoked Page Reader and manual execution workflow; automatic background observation and execution are not implemented.
- The CLI's stdout is checked against the response size after process completion; stderr is discarded by the Python host. The Windows launcher forwards the Python host's stderr to Chrome's native-host diagnostics.
- The PING and SYSTEM_STATUS paths are verified only on the development Windows machine; a clean-machine installation test remains outstanding.
- Do not treat this host foundation as production-ready.
