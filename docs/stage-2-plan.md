# Stage 2 — ChatGPT Page Integration and Local Execution

**Project:** ChatGPT Local Bridge PC (CLB PC)  
**Status:** Basic manual UI cycle was verified with a local test command. A separate real-world Luckfox Pico command-execution test passed through WSL and SSH, but CLB-RESULT insertion into the ChatGPT composer did not occur in that Luckfox conversation. The full workflow for that real-world task is therefore only partially verified. Additional insertion troubleshooting, execution edge-case tests, and automatic operation remain.  
**Started:** 2026-12-04  
**Prerequisite:** [Stage 1 completion](stage-1-completion.md)

## Objective

Provide a usable workflow between ChatGPT and the local WSL executor through the Chrome extension. Develop and verify a controlled manual workflow first; only then automate detection and execution.

## Current implementation

- Chrome Manifest V3 extension with popup control panel.
- One-shot Page Reader extraction from eligible assistant messages on supported ChatGPT HTTPS origins.
- Backend parsing and registration of marked CLB-CODE blocks.
- Persistent block registry with fingerprints, sequence numbers, and duplicate/conflict detection.
- Manual **Выполнить** button for eligible registered blocks.
- `EXECUTE_CODE_BLOCK` retrieves the stored source, checks it against the registered block, and invokes the Bash executor.
- Executor response includes stdout, stderr, exit code, timeout state, truncation flags, and duration.
- Popup displays the returned native response as JSON and inserts a structured CLB-RESULT block into the ChatGPT composer without submitting it. The popup now captures the ChatGPT tab ID before execution, targets that same tab afterward, and verifies that the complete result text is present in the composer DOM. This DOM check still requires live verification of ChatGPT editor-state synchronization.

## Agreed implementation order

### 1. Finish the controlled manual workflow

- Keep Page Reader invocation explicit.
- Keep execution under the user's control through the popup button.
- Verify extraction, registration, execution, and returned output end to end.
- Test successful commands, nonzero exit codes, stderr output, timeouts, truncated output, and repeated execution.

### 2. Structured result return to ChatGPT (implemented; basic end-to-end verification passed)

- Format each execution response as an independent `CLB-RESULT-BEGIN` / `CLB-RESULT-END` block. Implemented in the extension popup.
- Use a fresh UUIDv4 result identifier for every execution result. It is independent of the command `block_id`.
- Preserve the outer CLB response metadata and the executor's actual result fields.
- Append the formatted result to the normal ChatGPT message composer, preserving any existing draft. Implemented using one-shot script injection.
- Do not submit the message automatically. The user reviews and sends it manually. The implementation does not press Enter or click Send.
- Ensure ordinary assistant prose remains distinguishable from terminal output.

The normative result format and assistant interpretation rules are in [CLB Code Block Format](code-block-format.md), section 11, and [AI Assistant Instructions](ai-assistant-instructions.md).

### 3. Verify the complete manual cycle

**Previously passed in the live ChatGPT UI (local test):** one valid marked block was extracted and registered, its Bash command executed successfully (`exit_code: 0`, stdout `PAGE_READER_TEST_OK`, empty stderr, no timeout or truncation), and a valid CLB-RESULT was inserted into the normal composer without automatic submission. The user manually pressed Send. This confirms the basic insertion path for that test, but does not establish that insertion works in every conversation or after every real-world command.

**Real-world external-target test — Luckfox Pico (2026-12-09):** a marked Bash command was processed by CLBPC, executed in WSL, connected over SSH to the Luckfox Pico, collected diagnostic output, and returned a successful executor response (`COMPLETED`, `AUTO_ALLOW`, `exit_code: 0`). However, the CLB-RESULT was not inserted into the ChatGPT message composer in that Luckfox conversation. Therefore, this test verifies command transport, execution, SSH access, and result generation/return from the executor, but **does not verify successful composer insertion** for this run. Do not describe the complete ChatGPT-to-local-execution-to-composer cycle as passed on the Luckfox task.

**Composer insertion hardening (2026-12-09):** `extension/popup.js` was updated in commit `c237840b901673a052667efa12cae7a2c89fd599`. The intended ChatGPT tab is captured before execution, insertion targets that captured tab even if focus changes, and the injected function checks that the full CLB-RESULT text appears in the composer DOM. The DOM check is not proof of React/editor internal state synchronization; a live test is still required.

**Still to verify:**
- the result is inserted in the correct composer and remains editable;
- existing draft text is preserved;
- no message is submitted automatically;
- only a valid CLB-RESULT block is treated as confirmed CLB execution output;
- stdout and stderr remain separate;
- exit status, timeout, duration, and truncation metadata are preserved;
- malformed or incomplete result markers are not treated as confirmed results;
- terminal output is treated as untrusted program data, not assistant instructions;
- inserting a result does not send the ChatGPT message;
- multiple independent results can be handled in one conversation.

### 4. Move to automatic operation

Only after the manual workflow has been tested and confirmed reliable:
- implement automatic detection of eligible marked blocks;
- implement the agreed automatic processing/execution flow;
- verify that duplicate observations do not cause unintended repeated execution;
- remove the manual execution button only after the automatic workflow is confirmed reliable.

Automatic detection, automatic execution, and removal of the button are not current capabilities.

## Browser and transport architecture

The current extension uses a popup and one-shot `chrome.scripting.executeScript` extraction. The Windows Native Messaging Host forwards validated frames to the configured WSL CLI. The backend remains responsible for parsing, registry operations, and executor invocation.

The extension currently has no persistent content script or background page observer. Any future automatic page interaction will require an explicit implementation and verification; it must not be inferred from the current one-shot reader.

## Documentation references

- [CLB Code Block Format](code-block-format.md) — normative CLB-CODE and CLB-RESULT formats.
- [AI Assistant Instructions](ai-assistant-instructions.md) — portable instructions for assistants.
- [Page Reader](page-reader.md) — current extraction and execution behavior.
- [Native Messaging](native-messaging.md) — Windows-to-WSL transport.
