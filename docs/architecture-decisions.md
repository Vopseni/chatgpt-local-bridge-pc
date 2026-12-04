# Architecture Decisions

This document records accepted architectural decisions for ChatGPT Local Bridge PC (CLB PC). It describes intended design; it does not imply that planned components have already been implemented.

## AD-001: JSON-first request transport

**Status:** Accepted — 2026-12-04

The primary interaction model is a general JSON request/response transport, not a collection of extension buttons mapped one-to-one to backend operations.

The intended flow is:

`ChatGPT / user task → Chrome extension → Windows Native Messaging host → WSL CLI and Policy Engine → JSON response`

The extension transports structured requests and responses. The backend validates the protocol, applies local policy, executes only supported operations, and returns a structured result.

### Diagnostic actions

The extension popup may expose a small **Diagnostics** section for explicit, user-triggered checks:

- `PING` — verify that the bridge transport responds.
- `SYSTEM_STATUS` — report basic backend runtime information.

These are diagnostic controls, not the long-term interaction model. Operations such as `LIST_FILES` and `READ_FILE` must not receive dedicated popup buttons merely because they exist in the backend.

## AD-002: Separate policy management from request execution

**Status:** Accepted — 2026-12-04

CLB PC will provide a local, user-controlled way to manage security policy. The initial policy model must distinguish:

1. **Allowed filesystem paths** — locations in which configured operations may work.
2. **Denied filesystem paths** — locations that remain inaccessible.
3. **Automatically allowed operations** — operations that may run without an interactive approval.
4. **Approval-required operations** — operations that require explicit local user approval.
5. **Always-denied operations** — operations that cannot be authorized through an ordinary approval flow.

A deny rule takes precedence over an allow rule. More-specific path rules must not accidentally weaken a broader security boundary. The exact matching and path-normalization semantics must be specified and tested before implementing an editable policy manager.

## AD-003: Responsibility boundaries

**Status:** Accepted — 2026-12-04

Responsibilities are separated as follows:

- **Top-level installer (`install.ps1`):** orchestrates first-time installation and maintenance workflows.
- **Local CLB settings manager:** provides the trusted local interface for editing policy, reviewing changes, and applying settings.
- **Chrome extension:** transports requests, exposes diagnostics, and displays relevant connection/security state. It is not the authority for granting permissions.
- **WSL Policy Engine:** remains the final enforcement point for every operation, regardless of what the extension or request claims.

The specialized Windows Native Messaging installer remains a component called by the top-level installer; it is not replaced by a monolithic installer.

## AD-004: Security requirements for policy changes

**Status:** Accepted — 2026-12-04

- A request originating from ChatGPT must never be able to grant itself permissions or modify the active policy.
- Policy changes must be initiated through a trusted local user interface and require explicit local confirmation before activation.
- New configuration must be schema-validated and semantically checked before it replaces the active configuration.
- Preserve the last known-good configuration and provide a rollback path if validation or activation fails.
- Record policy changes in the local audit log, including the change outcome.
- Routine software updates must preserve user policy and other local settings; defaults and examples must remain separate from user configuration.
- The Policy Engine must fail closed if policy is missing, invalid, or cannot be safely loaded.

## AD-005: Portable policy profiles

**Status:** Accepted as a future capability — 2026-12-04

Export/import of policy profiles is a planned convenience feature. Imported profiles must be treated as untrusted input: validate schema, paths, operation identifiers, version compatibility, and machine-specific values before offering activation. Import must never silently broaden permissions or overwrite the active policy without explicit local confirmation.

## Implementation order

1. Complete and harden the general JSON request/response transport.
2. Move the existing PING and SYSTEM_STATUS controls into a Diagnostics section in the popup.
3. Specify the local settings manager and policy configuration model.
4. Implement management of allowed/denied paths and operation decisions.
5. Add validation, explicit confirmation, audit, backup, and rollback for policy changes.
6. Add safe export/import of portable policy profiles.

## Scope note

These decisions define the target architecture. Except for the separately documented and verified PING and SYSTEM_STATUS transport tests, the UI and policy-management capabilities above are planned work and must not be described as implemented until built and tested.
