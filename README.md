# ChatGPT Local Bridge PC

**CLB PC** is a portable local bridge between ChatGPT in a supported browser and a user's own computer.

> **Project status: early MVP implementation.** The Windows Native Messaging transport has completed successful Chrome → Windows → WSL → CLI round trips for PING and SYSTEM_STATUS on the development Windows 10 + WSL2 machine (2026-12-04). The project is not production-ready; other operations, security hardening, and clean-machine installation remain to be verified.

## MVP capabilities

- Strict JSON request parsing and UUID validation.
- Fail-closed YAML configuration loader; policy overrides are rejected.
- Local policy decisions; arbitrary shell is always denied.
- Bounded \`PING\`, \`SYSTEM_STATUS\`, \`LIST_FILES\`, \`READ_FILE\` and \`PROCESS_CODE_BLOCK_PAGE\` operations.
- Canonical path checks against configured allowed and denied roots.
- Append-only JSONL audit events; audit write failures prevent a response from being returned.
- One-request stdin/stdout CLI for local development.
- Windows Native Messaging host with length-prefixed framing, fixed WSL invocation, timeout, response correlation checks, and a dedicated Windows launcher executable.
- Per-user PowerShell installer for Chrome Native Messaging registration (HKCU), with an explicit extension-origin allowlist.
- Manifest V3 extension with explicit PING / SYSTEM_STATUS diagnostics and an explicitly invoked Page Reader. Page Reader injects a one-shot DOM extractor only into the active \`chatgpt.com\` / \`chat.openai.com\` tab using \`activeTab\` + \`scripting\`; there is no persistent content script or background page monitoring.
- Verified Chrome popup PING response: \`status: COMPLETED\`, \`decision: AUTO_ALLOW\`, \`result.pong: true\` (development machine, 2026-12-04).
- Verified Chrome popup SYSTEM_STATUS response: \`status: COMPLETED\`, \`decision: AUTO_ALLOW\`, \`result.platform: Linux\`, \`result.python: 3.10.12\` (development machine, 2026-12-04).
- Verified both diagnostic actions from the updated collapsible **Диагностика** popup section in Chrome (development machine, 2026-12-04).
- Re-verified PING and SYSTEM_STATUS after the shared JSON transport refactor; all 37 Python unit tests passed (development Windows 10 + WSL2, 2026-12-04).
- Metadata-only code-block lifecycle journal at \`~/.local/state/clb/code_blocks.jsonl\` (next to the operational audit log); request payloads and code bodies are not written to either audit log.
- Persistent code-block registry stores IDs and SHA-256 fingerprints, not code bodies.
- Unit tests for protocol, path restrictions, configuration, dispatch, code-block parsing/processing, and Native Messaging framing.

## Not implemented or not yet verified

- Successful installation on a clean second Windows machine / portability validation.
- End-to-end verification of Page Reader and \`PROCESS_CODE_BLOCK_PAGE\` through Chrome on the development machine (implementation added; awaiting user-side test).
- Assistant-initiated access to the local machine. The Page Reader currently requires an explicit user action in the extension popup and is only a transport test, not model-initiated control.
- Local approval UI and secure approval lifecycle.
- SEARCH_TEXT, GIT_STATUS and Goose scenario execution.
- Race-resistant filesystem operations and platform security review.

## CLB code blocks and assistant setup

CLB code blocks use explicit BEGIN/END markers and a persistent registry. New assistant-authored blocks should use a fresh UUIDv4 identifier; CLB assigns the persistent sequence number when the block is first registered.

- [Code block format specification](docs/code-block-format.md) — authoritative syntax, identifier, registry, and security rules.
- [AI assistant instructions](docs/ai-assistant-instructions.md) — standalone instructions to give any ChatGPT or other assistant.
- [Page Reader design](docs/page-reader.md) — extraction and validation data flow.

## Local CLI test

Requires Python 3.10 or newer.

\`\`\`sh
python -m pip install -r requirements.txt
cp config/bridge.example.yaml config/bridge.yaml
mkdir -p ~/workspace
# Edit filesystem.allowed_roots and audit.path in bridge.yaml before use.
printf '{"protocol":"clb/1","type":"REQUEST","request_id":"00000000-0000-4000-8000-000000000001","operation":"PING","target":{},"arguments":{}}' \\
  | python -m bridge.cli --config config/bridge.yaml
\`\`\`

The example config expects \`~/workspace\` to exist. Keep \`bridge.yaml\` private; it is ignored by Git. The CLI reads one JSON request from stdin and writes one JSON response to stdout. It does not expose a TCP/HTTP listener, launch a shell, or connect to Chrome.

Run unit tests:

\`\`\`sh
python -m unittest discover -s tests -v
\`\`\`

See [architecture decisions](docs/architecture-decisions.md), [architecture](docs/architecture.md), [security model](docs/security-model.md), [protocol](docs/protocol.md), and the [Native Messaging host notes](docs/native-messaging.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
