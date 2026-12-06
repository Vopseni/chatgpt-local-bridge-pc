# ChatGPT Page Reader (initial implementation)

## Scope

The first Page Reader implementation is an explicitly invoked, one-shot DOM reader. It is not a background observer and does not continuously monitor tabs.

The extension popup checks that the active tab is HTTPS on exactly one of:
- `chatgpt.com`
- `chat.openai.com`

It then injects a self-contained function with `chrome.scripting.executeScript`. The function inspects only message containers marked with `data-message-author-role="assistant"`, then examines standalone `code` elements. It returns only text containing a CLB begin/end marker. User-message code and surrounding conversation text are ignored. If ChatGPT changes this DOM attribute, extraction fails closed (no blocks found).

## Data flow

1. The user explicitly invokes **Прочитать CLB-блок на этой странице** in the extension popup.
2. The popup validates the active tab origin.
3. A one-shot function extracts marked code text from assistant-turn `code` elements.
4. The popup sends a `PROCESS_CODE_BLOCK_PAGE` request through Native Messaging.
5. The WSL backend runs the strict parser and metadata-only processor.
6. The backend returns the count, block IDs, persistent sequence numbers, and per-block statuses. It does not return code bodies.
7. The persistent registry records each validated block ID, SHA-256 fingerprint, and sequence number in `code_block_registry.json`; the lifecycle journal records metadata-only events in `code_blocks.jsonl`, next to the configured operational audit log.

## Code block authoring contract

The authoritative syntax and identifier rules are documented in [CLB Code Block Format Specification](code-block-format.md). A standalone, copyable set of model-facing rules is available in [AI Assistant Instructions](ai-assistant-instructions.md).

For newly authored blocks, assistants MUST use a fresh UUIDv4-shaped ID prefixed with `CLB-`, with the exact same value in BEGIN and END. The assistant must not assign the global sequence number; CLB assigns it on first registration and returns it with the per-block status. The model-facing instruction is portable and must not rely on conversation memory.

The current parser intentionally retains its established identifier grammar for backward compatibility; it accepts UUIDv4 IDs but does not yet enforce UUIDv4 as a parser-level requirement. The parser independently validates marker structure and registry identity. The registry remains authoritative for duplicate and changed-content detection. Registry format version 1 is migrated to version 2; existing entries receive stable sequence numbers based on their stored first-seen timestamps, with block ID as a tie-breaker. New registrations receive the next sequence under the cross-process registry lock.

## Permissions

The extension uses:
- `nativeMessaging` for the local bridge;
- `activeTab` to access the tab explicitly selected by the user;
- `scripting` for the one-shot DOM extraction.

There are no `host_permissions`, persistent content scripts, or automatic page observers in this version.

## Limits and security properties

- Only ChatGPT web origins listed above are accepted.
- Only marked code blocks are extracted from code elements; ordinary page text is ignored.
- Transfer request size is capped at 60,000 serialized UTF-8 bytes.
- The backend re-validates marker structure, matching IDs, duplicate IDs, count and block-size limits.
- The code body exists transiently in the browser-to-backend request so it can be parsed and fingerprinted. It is not written to the operational audit log, lifecycle journal, or registry, and it is not returned in the response.
- The registry persists across Chrome and CLB restarts. A repeated ID with the same SHA-256 is reported as `ALREADY_SEEN`; the same ID with a different SHA-256 is reported as `CONFLICT`. Neither case is treated as a new block.
- Registry updates are serialized across backend processes and written atomically. An unreadable or corrupt registry fails closed.
- The Page Reader result includes `new`, `already_seen`, and `conflicts` counts plus per-block statuses containing each block ID, its persistent sequence number, and its status. `VALIDATED` means parsed and registered only; it does not mean code was submitted or executed.
- Malformed or ambiguous blocks fail closed.
- The operation does not execute commands, write files, or change system state.

## DOM extraction diagnostics

When no marked block is found, the popup displays counters only (no message text or code):
- `assistantMessages`: message containers matching the current assistant-role selector;
- `assistantCodeBlocks`: code/preformatted elements inspected inside those containers;
- `assistantMarkedCodeBlocks`: marked code/preformatted elements inside assistant containers;
- `allCodeBlocks`, `markedCodeBlocks`, `markedPreformatted`, and `markedElements`: page-wide diagnostic counts.

These counters help distinguish a changed ChatGPT DOM selector from a code-block markup mismatch. Additional structural diagnostics include the marked block's ancestor chain, a limited view of nearby child structure, and action controls (buttons / role=button) found inside ancestors of the marked block. For those controls, only technical attributes such as `aria-label`, `title`, `data-testid`, `role`, element classes, and a shallow parent-wrapper description are collected; message text, code contents, HTML, and arbitrary attributes are not collected. They are displayed locally in the extension popup and are not sent to the backend or written to the audit log.

## Important limitation

The popup action is a manual development/test trigger. It proves only that a user-invoked browser extension can extract a marked block and deliver it to the local backend. It does **not** provide assistant-initiated access to the user's computer, and it must not be presented as if it did.

## Assistant turn identification

The Page Reader identifies assistant turns using the current ChatGPT DOM structure: the response-content branch and a sibling `.turn-action-controls` toolbar inside the same turn wrapper. It additionally requires the toolbar to contain an accessible `Прочитать вслух` or `Read aloud` button. If either structural signal is missing, extraction fails closed. It then extracts only marked code blocks inside the response-content branch; it does not execute code.
