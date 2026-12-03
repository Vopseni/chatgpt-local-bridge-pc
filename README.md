# ChatGPT Local Bridge PC

**CLB PC** is a planned, portable local bridge between ChatGPT in a supported browser and a user's own computer.

> **Project status: early MVP implementation.** The repository contains an initial Python read-only dispatcher and unit tests. It is not connected to Chrome or Native Messaging and is not production-ready.

## MVP capabilities

- Strict JSON request parsing and UUID validation.
- Local policy decisions; arbitrary shell is always denied.
- Bounded `PING`, `SYSTEM_STATUS`, `LIST_FILES` and `READ_FILE` operations.
- Canonical path checks against configured allowed and denied roots.
- Append-only JSONL audit events without file contents.
- Unit tests for protocol, path restrictions and dispatch behavior.

## Not implemented yet

- Chrome extension and Native Messaging hosts.
- Local approval UI and secure approval lifecycle.
- Chrome extension and Native Messaging hosts.
- SEARCH_TEXT, GIT_STATUS and Goose scenario execution.
- Race-resistant filesystem operations and platform security review.

## Quick test

Requires Python 3.10 or newer.

```sh
python -m unittest discover -s tests -v
```

The dispatcher is currently a Python library, not a network service or shell command runner. See [architecture](docs/architecture.md), [security model](docs/security-model.md) and [protocol](docs/protocol.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
