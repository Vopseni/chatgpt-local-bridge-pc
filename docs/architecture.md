# Architecture

**Status:** this document contains both current implementation facts and architectural design intent. Components explicitly labelled as planned are not implemented merely because they appear in the target architecture.

## Current implementation

- Chrome Manifest V3 popup with diagnostics, one-shot Page Reader extraction, and a manual execution action for registered code blocks.
- Windows Native Messaging launcher and Python host forwarding requests to the WSL CLI.
- Python dispatcher, local policy decision, marked-block parser/processor, persistent metadata registry, source store, and bounded Bash executor.
- CLB-CODE extraction/registration and `EXECUTE_CODE_BLOCK` are separate operations. The latter is currently configured as `AUTO_ALLOW` and invoked by the user through the popup.
- The popup displays the executor response as JSON and appends a structured CLB-RESULT block to the active ChatGPT composer without submitting it. Live UI compatibility still requires end-to-end verification.

## Target components

1. **Browser extension** — currently provides a popup-triggered one-shot Page Reader for marked assistant code blocks and a manual execution control. Continuous detection and automatic execution are planned, not implemented.
2. **Native Messaging host** — platform-specific process started by the browser. It validates framing and message size, then forwards structured requests to the local policy gateway.
3. **Policy gateway** — authoritative enforcement point. It validates the protocol, operation schema, request ID, path, executable identity and configured policy. It decides allow, require-approval or deny.
4. **Executors** — currently include bounded filesystem handlers and the marked-code Bash executor. The Bash executor runs the source retrieved by registered `block_id`; it is not the same operation as unrestricted raw-shell requests. Additional fixed handlers such as search and Git status are design candidates, not assumed current capabilities.
5. **Approval manager** — planned. A complete interactive approval UI and approval lifecycle are not implemented.
6. **Goose scenario runner** — planned/constrained integration; do not assume a complete scenario workflow is available.
7. **Audit logger** — the current implementation includes metadata-only code-block lifecycle records and configured operational audit logging. Do not assume every target-architecture audit property is implemented without checking the code.

## Trust boundaries

ChatGPT content, model output, browser DOM and request JSON are untrusted. A field such as `source: chatgpt.chrome` is descriptive metadata, not proof of identity. The browser's Native Messaging allowlist limits which extension can start a host, but the host must still validate every message.

The policy gateway, not the model or extension, makes authorization decisions.

## Request lifecycle

1. Extension recognizes a complete versioned request block.
2. Host validates message framing and size.
3. Gateway validates schema and rejects duplicate request IDs.
4. Gateway canonicalizes and validates paths and registered program/scenario identifiers.
5. The dispatcher/policy returns a decision such as DENY, AUTO_ALLOW, or REQUIRE_APPROVAL.
6. For the current marked-code workflow, the user separately invokes `EXECUTE_CODE_BLOCK`; that operation is currently `AUTO_ALLOW`. A REQUIRE_APPROVAL decision currently cannot be completed through an approval UI and returns a waiting/error response.
7. The executor response is returned to the popup and displayed as JSON.
8. The popup formats the response as a uniquely identified CLB-RESULT block and injects it into the active ChatGPT composer. It preserves an existing draft and does not submit the message; end-to-end UI verification remains.

## Platform strategy

Shared policy and executor logic should be Python. Native Messaging registration and process launching are platform adapters:
- Windows host, including optional invocation of a specifically configured WSL distribution.
- Linux host.
- WSL installation profile using the Linux host and Windows Chrome registration bridge as needed.

The first supported development target is Windows + Chrome + WSL Ubuntu. Cross-platform support must be added and tested incrementally.
