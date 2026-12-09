# Changelog

## Unreleased

- Increased the Bash executor output cap to 64 KiB (65,536 bytes) independently for stdout and stderr; retained explicit per-stream truncation flags and added regression coverage.

- Verified the refactored shared JSON transport in Chrome: PING and SYSTEM_STATUS both returned correlated, valid responses; all 37 Python unit tests passed (development Windows 10 + WSL2, 2026-12-04).

- Refactored the popup Native Messaging client to accept a complete CLB JSON request envelope and independently validate the correlated response; PING and SYSTEM_STATUS now call this shared transport.

- Verified both PING and SYSTEM_STATUS from the updated collapsible **Диагностика** popup section in Chrome on the development Windows 10 + WSL2 machine (2026-12-04); documented exact outcomes and scope in `docs/native-messaging.md`.

- Moved PING and SYSTEM_STATUS checks into a collapsible **Диагностика** section in the extension popup; kept response/status output visible and left the JSON transport unchanged.

- Recorded accepted architecture decisions for JSON-first request transport, popup diagnostics, local policy management, deny-overrides-allow enforcement, policy-change safeguards, and future portable policy profiles in `docs/architecture-decisions.md`.

- Added a popup action for `SYSTEM_STATUS` and verified its Chrome → Windows Native Messaging → WSL → CLI round trip on the development machine (`Linux`, Python `3.10.12`, `COMPLETED` / `AUTO_ALLOW`).
- Verified the full Chrome popup PING round trip alongside SYSTEM_STATUS; updated project status and Native Messaging documentation.

- Added a Windows executable launcher for Chrome Native Messaging; it validates the calling extension origin and forwards raw standard streams to the existing Python host.
- Updated the per-user Windows installer to build and register the executable launcher instead of incorrectly relying on a manifest `args` field.
- Documented the Native Messaging launch contract, Windows installation requirements, and troubleshooting steps.
