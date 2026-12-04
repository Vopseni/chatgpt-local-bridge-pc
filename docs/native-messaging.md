# Windows Chrome Native Messaging Host

**Status:** The installer and executable launcher are implemented. The Chrome → Windows → WSL → CLI round trip still requires a successful PING on the target Windows installation before it can be called verified.

## Purpose and process layout

The Windows component is a transport adapter only:

```text
Chrome extension
  → Native Messaging (stdin/stdout frames)
  → clb-native-host.exe (small Windows launcher)
  → Windows Python + native_host/host.py
  → wsl.exe --distribution Ubuntu-22.04 --cd <project> --exec <venv-python> -m bridge.cli
  → CLB dispatcher and policy in WSL
```

Chrome's Native Messaging manifest `path` must identify the executable host process. The manifest format does not provide an `args` array for passing a Python script and its configuration. Chrome starts the executable in `path` and supplies the calling extension origin as its first command-line argument; on Windows it also supplies `--parent-window=<handle>`.

For that reason, the installer compiles `native_host/windows_launcher.cs` into `%LOCALAPPDATA%\\CLBPC\\clb-native-host.exe`. The launcher:

- checks that Chrome's supplied extension origin matches the extension ID used during installation;
- reads the generated local `host-launcher.txt` file for the fixed Python, host-script, host-config paths and extension ID;
- starts Python with `host.py --config host-config.json`;
- forwards stdin, stdout and stderr as raw bytes, preserving the Native Messaging framing;
- never places request content into command-line arguments and never launches a shell.

The Python host does not change. It validates the incoming CLB envelope, invokes WSL with a fixed argument array and `shell=False`, and returns the CLI response over Native Messaging.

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
cd ~/chatgpt-local-bridge-pc
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$PWD/scripts/install-native-host.ps1")" -ExtensionId kafhkhckhamjmeljejgjhjjhganeghjg
```

The extension ID above is specific to the current unpacked extension installation. If Chrome generates a different ID on another machine or after changing the extension identity, rerun the installer with that exact ID.

The installer keeps machine-specific paths and host configuration under `%LOCALAPPDATA%\\CLBPC`; these files must not be committed. It does not change the WSL project configuration, execute arbitrary shell commands from extension messages, or register a host for other Windows users.

After the installer reports success, completely exit and restart Chrome, open the CLB PC extension popup, and click **Send PING**. A successful round trip must display the CLI response with `status: COMPLETED` and `result.pong: true`.

## Chrome extension

The `extension/` directory contains a minimal Manifest V3 extension. Its popup has one explicit **Send PING** action. The service worker connects to `com.clbpc.native_host` and checks the response request ID. The extension requests only `nativeMessaging`; it has no content scripts, host permissions, or access to ChatGPT page content.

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
- The host currently has no replay cache, request deduplication, interactive approval UI, or ChatGPT page integration.
- The CLI's stdout is checked against the response size after process completion; stderr is discarded by the Python host. The Windows launcher forwards the Python host's stderr to Chrome's native-host diagnostics.
- The installer and launcher source are implemented, but the complete Chrome → Windows → WSL → CLI PING must be tested on the target Windows machine.
- Do not treat this host foundation as production-ready.
