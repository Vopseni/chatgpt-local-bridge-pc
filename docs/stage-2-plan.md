# Stage 2 — Browser Transport (Plan)

**Project:** ChatGPT Local Bridge PC (CLB PC)  
**Status:** In progress  
**Started:** 2026-12-04  
**Prerequisite:** [Stage 1 completion](stage-1-completion.md)

## Objective

Connect the Chrome extension to the already-tested local CLI through a Windows Native Messaging Host, with Windows acting only as a constrained transport adapter to the intended WSL distribution.

## Planned components

- `native-host/windows/`: Windows Native Messaging Host.
- `extension/`: Chrome extension and its background/service-worker logic.
- `docs/native-messaging.md`: installation, registration, framing, and troubleshooting.
- Integration tests for message framing, validation, size limits, timeout behavior, and error handling.

## Transport design

Chrome Native Messaging uses a 4-byte little-endian message length followed by a UTF-8 JSON message. The host must enforce a strict maximum frame size before allocating or parsing the payload.

The host will:
1. Accept messages only from the registered extension identity; it must not trust a JSON field such as `source` or `operator` as proof of identity.
2. Validate message framing, UTF-8, JSON object shape, protocol version, request ID, and permitted message type.
3. Reject oversized, malformed, duplicate/replayed, or unsupported requests.
4. Invoke only the fixed CLB CLI entry point using a fixed `wsl.exe` argument vector and an explicitly configured WSL distribution. It must not pass request content to a shell command string.
5. Apply timeouts and bounded stdout/stderr handling.
6. Return one bounded JSON response using Native Messaging framing.
7. Fail closed if configuration, WSL invocation, CLI execution, or response validation fails.

The host must never expose arbitrary command execution. The local CLB policy gateway remains responsible for operation authorization, path restrictions, and audit logging.

## Configuration and installation

- Keep runtime configuration private; do not commit `config/bridge.yaml`, audit logs, user paths, credentials, or machine-specific values.
- The WSL distribution name and project/config paths must be explicit local installation settings, not assumed from the Windows username or a guessed distro alias.
- The extension ID must be fixed and explicitly allowlisted by the host registration. Do not accept arbitrary extension origins.
- Provide installation and removal instructions and avoid requiring administrator privileges where possible.

## Implementation sequence

1. Finalize the Native Messaging host contract and error model.
2. Implement and unit-test the Windows host independently of Chrome.
3. Add the Chrome extension with the minimum permissions required to connect to the host.
4. Register the host for the exact extension ID.
5. Verify a harmless `PING` round trip from Chrome through Windows into WSL and back.
6. Only then add any ChatGPT page integration and the controlled result-return mechanism.

## Exit criteria

Stage 2 is complete only when a real Chrome extension can send a harmless test request through the registered Windows host to the WSL CLI and receive the validated response, with malformed/oversized requests rejected and arbitrary shell execution unavailable.
