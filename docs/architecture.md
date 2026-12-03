# Architecture

## Components

1. **Browser extension** — detects explicitly marked protocol blocks in ChatGPT pages and communicates with the Native Messaging host. It must not infer executable commands from ordinary prose.
2. **Native Messaging host** — platform-specific process started by the browser. It validates framing and message size, then forwards structured requests to the local policy gateway.
3. **Policy gateway** — authoritative enforcement point. It validates the protocol, operation schema, request ID, path, executable identity and configured policy. It decides allow, require-approval or deny.
4. **Fixed executors** — implement narrowly scoped operations such as listing files, reading bounded text files, searching text and reading Git status. No executor accepts arbitrary shell strings.
5. **Approval manager** — displays the exact operation, target, arguments and digest to the local user. Approval is time-limited and bound to the exact request.
6. **Goose scenario runner** — invokes only registered scenarios with constrained tools. Model output is untrusted and every tool call is checked by the gateway.
7. **Audit logger** — append-only JSONL event stream with secret redaction.

## Trust boundaries

ChatGPT content, model output, browser DOM and request JSON are untrusted. A field such as `source: chatgpt.chrome` is descriptive metadata, not proof of identity. The browser's Native Messaging allowlist limits which extension can start a host, but the host must still validate every message.

The policy gateway, not the model or extension, makes authorization decisions.

## Request lifecycle

1. Extension recognizes a complete versioned request block.
2. Host validates message framing and size.
3. Gateway validates schema and rejects duplicate request IDs.
4. Gateway canonicalizes and validates paths and registered program/scenario identifiers.
5. Policy returns DENY, AUTO_ALLOW or REQUIRE_APPROVAL.
6. Approved fixed executor/scenario runs with bounded time and output.
7. Result and audit events are returned to the extension.

## Platform strategy

Shared policy and executor logic should be Python. Native Messaging registration and process launching are platform adapters:
- Windows host, including optional invocation of a specifically configured WSL distribution.
- Linux host.
- WSL installation profile using the Linux host and Windows Chrome registration bridge as needed.

The first supported development target is Windows + Chrome + WSL Ubuntu. Cross-platform support must be added and tested incrementally.
