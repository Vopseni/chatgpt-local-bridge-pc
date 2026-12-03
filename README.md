# ChatGPT Local Bridge PC

**CLB PC** is a planned, portable local bridge between ChatGPT in a supported browser and a user's own computer.

It is designed around least privilege: the bridge accepts structured requests, validates them against local policy, executes a small set of safe read-only operations automatically, and requires local approval for actions that can change state.

> **Project status: early design / bootstrap.** The repository currently contains architecture, protocol and configuration drafts. A working browser extension, native host and executor have not yet been implemented. Do not use this project to execute commands or expose a computer to ChatGPT.

## Design goals

- Avoid manual copying of commands and results between ChatGPT and a terminal.
- Never expose an unrestricted shell to the model.
- Automatically allow only explicitly listed read-only operations.
- Require local approval for file changes, patch application, builds, deployment, flashing and service restarts.
- Support Goose only through pre-registered scenarios with constrained tools.
- Keep policy enforcement local and independent of model output.
- Keep user-specific paths, credentials, logs and machine configuration out of the public repository.
- Support Windows, Linux and WSL through platform-specific Native Messaging hosts.

## Planned architecture

`ChatGPT (Chrome extension) → Native Messaging host → policy gateway → fixed executor / approved Goose scenario → audit log → response`

The browser extension is intended to detect an explicit, versioned request block in a ChatGPT conversation. The local host validates the message; it does not trust a claimed source field or an approval flag supplied by the request.

## Version 1 policy

| Operation | Default policy |
|---|---|
| `PING`, `LIST_FILES`, `READ_FILE`, `SEARCH_TEXT`, `GIT_STATUS`, `SYSTEM_STATUS` | Automatic, subject to path and size limits |
| `WRITE_FILE`, `EDIT_FILE`, `APPLY_PATCH`, `DELETE_FILE` | Local approval |
| `BUILD`, `FLASH`, `DEPLOY`, `RESTART_SERVICE` | Local approval |
| Registered Goose scenario | Local approval in v1 |
| Arbitrary shell / arbitrary executable arguments | Denied |

Deny rules take precedence over allow rules. Paths must be canonicalized and checked after resolving symlinks. The original SDK directory must remain explicitly excluded when using the Luckfox workspace example.

## Repository layout

- `docs/` — architecture, protocol and security model.
- `config/` — safe example configuration and JSON schemas.
- `scenarios/` — examples of declarative Goose scenario definitions.
- `bridge/`, `executors/` — planned Python implementation.
- `native-host/` — planned platform-specific Native Messaging hosts.
- `chrome-extension/` — planned browser extension.
- `tests/` — planned security and protocol tests.

## Development principles

1. Fail closed if configuration is missing, invalid or ambiguous.
2. Never execute a shell string received from ChatGPT.
3. Use fixed operation handlers and argument arrays, not shell interpolation.
4. Bind approvals to an immutable request digest, target and expiry.
5. Reject duplicate request IDs and record the decision in an append-only audit log.
6. Redact secrets from logs and outputs.
7. Keep the public example configuration separate from the user's private runtime configuration.

## Status

This is an initial public project scaffold, not a production-ready security product. See [Security model](docs/security-model.md), [Protocol](docs/protocol.md) and [Architecture](docs/architecture.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
