# Stage 2 — Browser Transport (Plan)

**Project:** ChatGPT Local Bridge PC (CLB PC)  
**Status:** In progress — Windows host foundation and minimal Chrome PING extension committed; host registration and end-to-end verification remain.  
**Started:** 2026-12-04  
**Prerequisite:** [Stage 1 completion](stage-1-completion.md)

## Objective

Connect the Chrome extension to the already-tested local CLI through a Windows Native Messaging Host, with Windows acting only as a constrained transport adapter to the intended WSL distribution.

## Planned components

- `native_host/host.py`: Python Windows Native Messaging Host.
- `native_host/host-config.example.json`: portable template; actual machine paths stay in a private local copy.
- `extension/`: minimal Manifest V3 extension with a popup PING action and service-worker Native Messaging client.
- `docs/native-messaging.md`: current host contract and remaining installation work.
- Unit tests for framing, configuration validation, fixed WSL arguments, timeout/error handling, and response correlation.

## Transport design

Chrome Native Messaging uses a 4-byte little-endian message length followed by a UTF-8 JSON message. The host must enforce a strict maximum frame size before allocating or parsing the payload.

The host foundation currently:
1. Relies on Chrome's Native Messaging manifest `allowed_origins` check for extension-origin authorization; the host does not treat JSON fields such as `source` or `operator` as identity proof.
2. Validates the 4-byte frame, frame size, UTF-8 JSON, and top-level object shape before forwarding. The existing WSL CLI remains responsible for full CLB protocol/request validation.
3. Rejects oversized and malformed input. Replay protection and duplicate-request tracking are not implemented.
4. Invokes only the fixed CLI entry point through a fixed `wsl.exe` argument vector and an explicitly configured WSL distribution. Request content is sent on stdin, never interpolated into a command or shell string.
5. Applies a configurable timeout. CLI stdout is checked against the response limit; stderr is discarded by the host.
6. Validates the response envelope and matches its `request_id` to the request before returning it with Native Messaging framing.
7. Returns a fail-closed protocol error if configuration, WSL invocation, CLI execution, or response validation fails.

The host must never expose arbitrary command execution. The local CLB policy gateway remains responsible for operation authorization, path restrictions, and audit logging.

## Configuration and installation

- Keep runtime configuration private; do not commit `config/bridge.yaml`, audit logs, user paths, credentials, or machine-specific values.
- The WSL distribution name and project/config paths must be explicit local installation settings, not assumed from the Windows username or a guessed distro alias.
- The extension ID must be fixed and explicitly allowlisted by the host registration. Do not accept arbitrary extension origins.
- Provide installation and removal instructions and avoid requiring administrator privileges where possible.

## Implementation sequence

1. ~~Finalize the initial Native Messaging host contract and error model.~~
2. ~~Implement and unit-test the initial Windows host independently of Chrome.~~
3. ~~Add a minimal Chrome extension with the minimum permissions required to connect to the host.~~
4. Register the host for the exact extension ID using a per-user Windows manifest and registry entry.
5. Verify a harmless `PING` round trip from Chrome through Windows into WSL and back.
6. Only then consider ChatGPT page integration and a controlled result-return mechanism; no page access is included in the current extension.

## Exit criteria

Stage 2 is complete only when a real Chrome extension can send a harmless test request through the registered Windows host to the WSL CLI and receive the validated response, with malformed/oversized requests rejected and arbitrary shell execution unavailable.
