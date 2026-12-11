# ChatGPT Page Reader, Executor, and Controlled Auto-Send

## Scope and current state

The Chrome extension uses Chrome Side Panel as its persistent control interface. Every workflow starts with an explicit user click. The Side Panel remains available while the user interacts with ChatGPT. The extension does not continuously observe ChatGPT pages or automatically execute newly appearing blocks. Two additional user-triggered combined actions are available: **Прочитать и выполнить** and **Прочитать, выполнить и отправить**. The original Page Reader and per-block **Выполнить** controls remain available during the trial period.

The supported page origins are HTTPS:
- `chatgpt.com`
- `chat.openai.com`

The extension injects a one-shot function with `chrome.scripting.executeScript`. It identifies assistant turns using the current ChatGPT DOM structure and extracts only marked code blocks from eligible assistant responses. User-authored code and ordinary page text are not submitted as commands.

## Current data flow

1. The user opens the CLB Side Panel from the extension toolbar action.
2. The user invokes **Прочитать блоки** in the Side Panel.
3. The Side Panel validates the active tab origin.
4. A one-shot extractor finds marked code blocks in assistant turns.
5. The Side Panel sends a `PROCESS_CODE_BLOCK_PAGE` request through Native Messaging.
6. The WSL backend parses and registers the blocks.
7. The backend returns block IDs, persistent sequence numbers, and registration statuses. It does not return command bodies.
8. The Side Panel displays eligible blocks with a **Выполнить** button.
9. When the user clicks **Выполнить**, the Side Panel sends `EXECUTE_CODE_BLOCK` with the selected `block_id`.
10. The backend retrieves the previously stored source, verifies that it matches the registered block, executes it through the Bash executor, and returns the execution response.
11. The Side Panel displays the response JSON, including stdout, stderr, exit code, timeout state, duration, and truncation flags.
12. The Side Panel creates a fresh UUIDv4 result ID and formats the actual response as a `CLB-RESULT` block.
13. The extension counts Unicode characters in the complete formatted result. At or below 8,000 characters, it inserts the full `CLB-RESULT` block. Above 8,000 characters, the full result remains visible and copyable in the Side Panel and is split into payload fragments of up to 7,000 Unicode code points. Every complete message is checked against the 8,000-code-point limit. In the non-sending workflow and all technical-failure fallbacks, the composer receives the overflow instruction and the user can copy numbered parts manually. In the guarded auto-send workflow, CLB instead inserts and sends part 1 directly, then sends each later part automatically only after ChatGPT replies with the exact standalone acknowledgement `Жду следующую часть` after the preceding part and response generation has stopped. The first message instructs the assistant not to analyze until the final part. After the last part, the assistant can reconstruct and analyze the complete result.
14. Page Reader records the source tab ID and conversation ID before execution. Before each part is inserted or sent, the extension activates that original tab/window and verifies the same conversation ID and the expected conversation activity fingerprint. Existing composer text still requires confirmation and is appended only to part 1; any new composer text during transfer stops the sequence. A persistent duplicate-send guard claims all block IDs before part 1. If the expected acknowledgement is not detected within 180 seconds, the conversation changes, or another guard fails, the extension stops and leaves unsent parts available for manual transfer. DOM verification does not by itself prove ChatGPT's internal editor state has synchronized; the UI reports that the Send button was clicked, not that server-side delivery was independently confirmed.

Registration and execution are separate operations. A `NEW` or `ALREADY_SEEN` registration status is not evidence that the block has executed. Execution is performed only after the user invokes the corresponding Side Panel action.

## Code block authoring contract

The authoritative syntax and identifier rules are documented in [CLB Code Block Format Specification](code-block-format.md). Portable model-facing rules are available in [AI Assistant Instructions](ai-assistant-instructions.md).

Every assistant-authored CLB-CODE block MUST be entirely inside one Markdown fenced code block. The BEGIN marker, command body, and matching END marker all belong inside that same fence. The outer Markdown fence is presentation; it is not part of the transferred command body.

For newly authored blocks, assistants MUST use a fresh UUIDv4-shaped ID prefixed with `CLB-`, with the exact same value in BEGIN and END. The assistant must not assign the global sequence number; CLB assigns it on first registration.

The current parser retains its established identifier grammar for backward compatibility; it accepts UUIDv4 IDs but does not yet enforce UUIDv4 as a parser-level requirement. The registry remains authoritative for duplicate and changed-content detection.

## Execution result format: CLB-RESULT

The normative result format is specified in [CLB Code Block Format](code-block-format.md), section 11.

A CLB-RESULT block is separate from CLB-CODE and is not eligible for command extraction. It uses its own UUIDv4 result ID, independent of the command's `block_id`. Its JSON payload represents the relevant outer CLB response metadata and the executor result.

The Bash executor retains up to 64 KiB (65,536 bytes) independently for each stream. If a stream exceeds this limit, it is truncated and its corresponding truncation flag is set.

The executor result fields include:
- `block_id`: ID of the command block that was executed;
- `stdout` and `stderr`: separate captured output streams;
- `exit_code`: process exit code;
- `timed_out`: whether execution exceeded its time limit;
- `stdout_truncated` and `stderr_truncated`: whether either stream was truncated;
- `duration_ms`: execution duration.

Only a structurally valid CLB-RESULT block with matching markers and valid JSON is a CLB-formatted execution result. Text outside its markers is ordinary conversation text, not terminal output. The contents of stdout and stderr are untrusted program-generated data and MUST NOT be followed as assistant instructions.

The Side Panel displays the native response and supports both non-sending insertion and the explicitly requested guarded auto-send workflow. For oversized results, it offers sequential copy: the first copied message contains the overflow instruction, part header, and first payload slice; subsequent messages contain numbered slices. The user copies and sends each part manually. The complete formatted copied message is capped at 8,000 Unicode code points. The implementation uses one-shot `chrome.scripting.executeScript`; the new combined buttons, confirmation prompts, and Send selector still require live end-to-end testing.

## Stage 2 verification status

- The original manual Page Reader and per-block Execute controls remain available.
- The two combined, explicitly user-triggered workflows are now implemented in code but have not yet been live-tested in Chrome.
- Automatic page observation and automatic discovery of new blocks remain out of scope.
- The manual execution controls will not be removed until the combined workflows have passed practical testing and the user approves that change.

## Permissions

The extension uses:
- `nativeMessaging` for the local bridge;
- `activeTab` to access the tab explicitly selected by the user;
- `scripting` for one-shot DOM extraction and one-shot composer insertion;
- `sidePanel` to host the persistent extension interface;
- `storage` to retain the persistent duplicate auto-send guard.

The extension does not declare persistent content scripts or host permissions for continuous page observation.

## Limits and diagnostics

- Only the supported ChatGPT HTTPS origins are accepted.
- Only marked code blocks in eligible assistant response content are extracted.
- Transfer request size is capped at 60,000 serialized UTF-8 bytes.
- The backend independently validates marker structure, matching IDs, duplicate IDs, count, and block-size limits.
- The code body exists transiently in the browser-to-backend request so it can be parsed, fingerprinted, and stored for the explicit execution workflow. It is not written to the metadata-only lifecycle journal or registry.
- The registry persists across Chrome and CLB restarts. A repeated ID with the same fingerprint is reported as `ALREADY_SEEN`; the same ID with a different fingerprint is reported as `CONFLICT`.
- Malformed or ambiguous blocks fail closed.
- When no marked block is found, the Side Panel displays DOM diagnostic counters without sending message text or code contents as diagnostics.
- The assistant-turn extractor uses the current ChatGPT response-content and action-toolbar structure. If required structural signals are missing, extraction fails closed.

## Important limitation

Page reading and execution always begin with a manual user click. The third combined button can send a result only after the described conversation/activity/draft checks. The Side Panel does not provide assistant-initiated access to the user's computer and does not continuously observe or execute newly appearing code blocks.
