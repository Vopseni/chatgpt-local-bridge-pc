# ChatGPT Local Bridge PC

**CLB PC** is a planned, portable local bridge between ChatGPT in a supported browser and a user's own computer.

> **Project status: early MVP implementation.** The repository contains a Python read-only dispatcher, YAML configuration loader, local CLI, a Windows Native Messaging host foundation, a per-user Windows installer, and a minimal Chrome extension that can issue an explicit PING. Windows installation and end-to-end testing are pending. The project is not production-ready.

## MVP capabilities

- Strict JSON request parsing and UUID validation.
- Fail-closed YAML configuration loader; policy overrides are rejected.
- Local policy decisions; arbitrary shell is always denied.
- Bounded `PING`, `SYSTEM_STATUS`, `LIST_FILES` and `READ_FILE` operations.
- Canonical path checks against configured allowed and denied roots.
- Append-only JSONL audit events; audit write failures prevent a response from being returned.
- One-request stdin/stdout CLI for local development.
- Windows Native Messaging host foundation with length-prefixed framing, fixed WSL invocation, timeout, and response correlation checks.
- PowerShell installer for per-user Chrome Native Messaging registration (HKCU), with an explicit extension-origin allowlist.
- Minimal Manifest V3 extension with a popup-only PING action and the `nativeMessaging` permission; no ChatGPT page access or content scripts.
- Unit tests for protocol, path restrictions, configuration, dispatch, and Native Messaging framing.

## Not implemented or not yet verified

- Successful Windows installation and Chrome → Windows → WSL → CLI round-trip verification.
- Local approval UI and secure approval lifecycle.
- SEARCH_TEXT, GIT_STATUS and Goose scenario execution.
- Race-resistant filesystem operations and platform security review.

## Local CLI test

Requires Python 3.10 or newer.

```sh
python -m pip install -r requirements.txt
cp config/bridge.example.yaml config/bridge.yaml
mkdir -p ~/workspace
# Edit filesystem.allowed_roots and audit.path in bridge.yaml before use.
printf '{"protocol":"clb/1","type":"REQUEST","request_id":"00000000-0000-4000-8000-000000000001","operation":"PING","target":{},"arguments":{}}' \
  | python -m bridge.cli --config config/bridge.yaml
```

The example config expects `~/workspace` to exist. Keep `bridge.yaml` private; it is ignored by Git. The CLI reads one JSON request from stdin and writes one JSON response to stdout. It does not expose a TCP/HTTP listener, launch a shell, or connect to Chrome.

Run unit tests:

```sh
python -m unittest discover -s tests -v
```

See [architecture](docs/architecture.md), [security model](docs/security-model.md), [protocol](docs/protocol.md), and the [Native Messaging host notes](docs/native-messaging.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
