# Windows Native Messaging Host

**Status:** Windows per-user installer and the minimal Chrome PING extension are committed. The installation has not yet been executed on a user's Windows machine, and end-to-end testing is pending.

## Purpose

The Windows process is a transport adapter only:

```text
Chrome extension
  → Native Messaging (stdin/stdout frames)
  → native_host/host.py (Windows Python)
  → wsl.exe --distribution Ubuntu-22.04 --cd <project> --exec <venv-python> -m bridge.cli
  → CLB dispatcher and policy in WSL
```

The host does not execute request-supplied commands. It forwards the JSON request to the existing CLI over stdin. The WSL CLI and its private `config/bridge.yaml` remain responsible for policy decisions and audit logging.

## Current implementation

- Native Messaging frames use a 4-byte little-endian unsigned length followed by UTF-8 JSON.
- Input frames are limited to 256 KiB; forwarded CLB requests are limited to 65,536 bytes.
- The host requires a JSON object and delegates full CLB protocol validation to `bridge.cli`.
- WSL is invoked with a fixed argument list and `shell=False`; request content is never placed in command-line arguments.
- The WSL distribution, project directory, Python path, and private bridge config path are read from a separate local JSON config.
- The timeout is configurable from 1 to 180 seconds (default template: 125 seconds).
- CLI responses are limited to 200,000 bytes, checked for the `clb/1` response envelope, and correlated with the original `request_id`.
- Native Messaging protocol output is written only to stdout. Host diagnostics go to stderr.
- Host-generated failures use a `REJECTED` / `DENY` response.

Chrome enforces extension-origin access using the Native Messaging manifest's `allowed_origins` list. A JSON `source` or `operator` field is not an identity mechanism. The extension ID is explicitly supplied to the installer and written into that allowlist.

## Windows per-user installation

The repository includes `scripts/install-native-host.ps1`. It is designed for the current Windows user and does not require administrator privileges. It:

1. Validates the exact 32-character Chrome extension ID.
2. Resolves the WSL user's home directory dynamically in the selected distribution (default: `Ubuntu-22.04`).
3. Checks that the expected repository, virtual-environment Python, private `config/bridge.yaml`, and host source exist in WSL.
4. Resolves the real Windows Python executable through `py -3` (not the Microsoft Store alias).
5. Copies `native_host/host.py` into `%LOCALAPPDATA%\CLBPC`.
6. Creates a private local host config and a Native Messaging manifest with only the supplied extension ID in `allowed_origins`.
7. Registers `com.clbpc.native_host` under the current user's Chrome Native Messaging registry key (`HKCU`).

Run it from WSL after pulling the latest repository changes and loading the unpacked extension in Chrome:

```bash
cd ~/chatgpt-local-bridge-pc
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$PWD/scripts/install-native-host.ps1")" -ExtensionId kafhkhckhamjmeljejgjhjjhganeghjg
```

The extension ID above is specific to the current unpacked extension installation. If Chrome generates a different ID on another machine or after changing the extension identity, rerun the installer with that exact ID.

The installer keeps machine-specific paths and host configuration under `%LOCALAPPDATA%\CLBPC`; these files must not be committed. It does not change the WSL project configuration, execute arbitrary shell commands from extension messages, or register a host for other Windows users.

After the installer reports success, completely exit and restart Chrome, open the CLB PC extension popup, and click **Send PING**. A successful round trip must display the CLI response with `status: COMPLETED` and `result.pong: true`.

## Chrome extension

The `extension/` directory contains a minimal Manifest V3 extension. Its popup has one explicit **Send PING** action. The service worker connects to `com.clbpc.native_host` and checks the response request ID. The extension requests only `nativeMessaging`; it has no content scripts, host permissions, or access to ChatGPT page content.

## Private host configuration

The installer generates `%LOCALAPPDATA%\CLBPC\host-config.json`. Its fields are:

| Field | Meaning |
|---|---|
| `wsl_distribution` | Exact WSL distribution name |
| `wsl_project_dir` | Absolute Linux path to the repository |
| `wsl_python` | Absolute Linux path to the project's virtual-environment Python |
| `wsl_config` | Absolute Linux path to the private `config/bridge.yaml` |
| `timeout_seconds` | Integer from 1 to 180 |

The example template is intentionally generic. Do not commit the generated config, Windows manifest, audit data, secrets, or user-specific paths.

## Security and known limitations

- The host is not a security boundary against malware or a compromised Windows user account.
- The host currently has no replay cache, request deduplication, interactive approval UI, or ChatGPT page integration.
- The CLI's stdout is checked against the response size after process completion; stderr is discarded. The WSL CLI is trusted local code, but this is not yet a hardened process sandbox.
- The installer and registry registration have not yet been exercised on the user's Windows machine.
- A successful Chrome → Windows → WSL → CLI PING has not yet been observed.

Do not treat this host foundation as production-ready.
