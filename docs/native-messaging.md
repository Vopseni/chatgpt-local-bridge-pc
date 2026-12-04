# Windows Native Messaging Host

**Status:** Initial host implementation, unit tests, and a minimal Chrome PING extension are present. Windows registration and end-to-end testing are not yet complete.

## Purpose

The Windows process is a transport adapter only:

\`\`\`text
Chrome extension
  → Native Messaging (stdin/stdout frames)
  → native_host/host.py (Windows Python)
  → wsl.exe --distribution Ubuntu-22.04 --cd <project> --exec <venv-python> -m bridge.cli
  → CLB dispatcher and policy in WSL
\`\`\`

The host does not execute request-supplied commands. It forwards the JSON request to the existing CLI over stdin. The WSL CLI and its private \`config/bridge.yaml\` remain responsible for policy decisions and audit logging.

## Current implementation

- Native Messaging frames use a 4-byte little-endian unsigned length followed by UTF-8 JSON.
- Input frames are limited to 256 KiB; forwarded CLB requests are limited to 65,536 bytes.
- The host requires a JSON object and delegates full CLB protocol validation to \`bridge.cli\`.
- WSL is invoked with a fixed argument list and \`shell=False\`; request content is never placed in command-line arguments.
- The WSL distribution, project directory, Python path, and private bridge config path are read from a separate local JSON config.
- The timeout is configurable from 1 to 180 seconds (default template: 125 seconds).
- CLI responses are limited to 200,000 bytes, checked for the \`clb/1\` response envelope, and correlated with the original \`request_id\`.
- Native Messaging protocol output is written only to stdout. Host diagnostics go to stderr.
- Host-generated failures use a \`REJECTED\` / \`DENY\` response.

Chrome enforces extension-origin access using the Native Messaging manifest's \`allowed_origins\` list. A JSON \`source\` or \`operator\` field is not an identity mechanism. The extension ID must be fixed in the manifest when Chrome integration is added.

## Private host configuration

Start from \`native_host/host-config.example.json\` and create a private local copy named \`host-config.json\` beside \`host.py\`. Replace the placeholder Linux paths with the actual WSL paths for the installation. Do not commit the local file.

Required fields:

| Field | Meaning |
|---|---|
| \`wsl_distribution\` | Exact WSL distribution name |
| \`wsl_project_dir\` | Absolute Linux path to the repository |
| \`wsl_python\` | Absolute Linux path to the project's virtual-environment Python |
| \`wsl_config\` | Absolute Linux path to the private \`config/bridge.yaml\` |
| \`timeout_seconds\` | Integer from 1 to 180 |

The template is intentionally generic. It must not contain a Windows username, personal path, audit data, or secrets.

## Local host invocation

The host expects to be launched by Chrome with \`--config <path-to-private-host-config.json>\`. For a manual diagnostic run, it can be started with Windows Python:

\`\`\`powershell
py -3 .\\native_host\\host.py --config .\\native_host\\host-config.json
\`\`\`

A manual run without Native Messaging framing is not a functional test; it will simply wait for framed input or exit at EOF.

## Chrome extension

The `extension/` directory contains a minimal Manifest V3 extension. Load it using Chrome's **Load unpacked** action and select that directory. Its popup has one explicit **Send PING** action. The service worker connects to `com.clbpc.native_host` and checks the response request ID. The extension requests only `nativeMessaging`; it has no content scripts, host permissions, or access to ChatGPT page content.

The extension can be loaded before the native host is registered, but PING will fail until registration is complete.

## Chrome registration (not yet implemented)

A complete installation still needs:

1. A Chrome Native Messaging host manifest containing the absolute Windows Python executable path, the absolute \`host.py\` path, the private config path in \`args\`, \`type: "stdio"\`, and the exact extension ID in \`allowed_origins\`.
2. A per-user registry key at \`HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\<host-name>\` whose default value points to the host manifest JSON file.
3. A Chrome extension with the \`nativeMessaging\` permission and the matching extension ID.
4. A real PING round trip and negative tests in Chrome.

Do not register a guessed extension ID or allow broad origins. The manifest and registry installer will be added together with the extension so that the host name, paths, and origin are consistent.

## Security and known limitations

- The host is not a security boundary against malware or a compromised Windows user account.
- The host currently has no replay cache, request deduplication, interactive approval UI, or ChatGPT page integration.
- The CLI's stdout is checked against the response size after process completion; stderr is discarded. The WSL CLI is trusted local code, but this is not yet a hardened process sandbox.
- Chrome's \`allowed_origins\` validation has not yet been exercised because the extension and registration manifest do not exist.
- No end-to-end Chrome → Windows → WSL → CLI test has been performed.

Do not treat this host foundation as production-ready.
