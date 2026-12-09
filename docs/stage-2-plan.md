# Stage 2 — ChatGPT Page Integration and Local Execution

**Project:** ChatGPT Local Bridge PC (CLB PC)  
**Status:** Basic manual UI cycle was verified with local test commands, including automatic CLB-RESULT insertion and user editing. A separate real-world Luckfox Pico command-execution test passed through WSL and SSH, but CLB-RESULT insertion into the ChatGPT composer did not occur in that Luckfox conversation. Multi-block execution and the persistent Side Panel UI remain to be verified.  
**Started:** 2026-12-04  
**Prerequisite:** [Stage 1 completion](stage-1-completion.md)

## Objective

Provide a usable workflow between ChatGPT and the local WSL executor through the Chrome extension. Develop and verify a controlled manual workflow first; only then automate detection and execution.

## Current implementation

- Chrome Manifest V3 extension using Chrome Side Panel for a persistent control panel.
- The toolbar action opens the Side Panel; the interface no longer uses the short-lived action popup.
- One-shot Page Reader extraction from eligible assistant messages on supported ChatGPT HTTPS origins.
- Backend parsing and registration of marked CLB-CODE blocks.
- Persistent block registry with fingerprints, sequence numbers, and duplicate/conflict detection.
- Manual **Выполнить** button for eligible registered blocks.
- `EXECUTE_CODE_BLOCK` retrieves the stored source, checks it against the registered block, and invokes the Bash executor.
- Executor response includes stdout, stderr, exit code, timeout state, truncation flags, and duration. Each stream is capped independently at 64 KiB (65,536 bytes).
- Side Panel displays the full returned native response. Composer insertion uses an 8,000-character threshold: at or below the threshold, the full structured CLB-RESULT is inserted; above it, a short instruction is inserted asking the assistant to request the full output from the user in sequential chunks. The complete result remains available in the Side Panel. Nothing is submitted automatically.

## Agreed implementation order

### 1. Finish the controlled manual workflow

- Keep Page Reader invocation explicit.
- Keep execution under the user's control through the **Выполнить** button.
- Verify extraction, registration, execution, and returned output.
- Test successful commands, nonzero exit codes, stderr output, timeouts, truncated output, and repeated execution.

### 2. Structured result return to ChatGPT (implemented; basic end-to-end verification passed)

**Large-output handling (implemented):** the extension counts Unicode characters in the complete formatted CLB-RESULT. Results up to and including 8,000 characters are inserted in full. Larger results remain available in the Side Panel, while the composer receives an instruction asking the assistant to request the output from the user in sequential chunks of at most 8,000 characters. The instruction explicitly avoids implying that the assistant can access the omitted Side Panel content. Manual boundary and end-to-end verification are pending.

- Format each execution response as an independent `CLB-RESULT-BEGIN` / `CLB-RESULT-END` block.
- Use a fresh UUIDv4 result identifier for every execution result. It is independent of the command `block_id`.
- Preserve the outer CLB response metadata and the executor's actual result fields.
- Append the formatted result to the normal ChatGPT message composer, preserving any existing draft.
- Do not submit the message automatically. The implementation does not press Enter or click Send.
- Ensure ordinary assistant prose remains distinguishable from terminal output.

The normative result format and assistant interpretation rules are in [CLB Code Block Format](code-block-format.md), section 11, and [AI Assistant Instructions](ai-assistant-instructions.md).

### 3. Verify the complete manual cycle

**Live local tests (2026-12-10):** one valid marked block was extracted and registered, executed successfully, and its CLB-RESULT was automatically inserted into the composer. The user confirmed no manual copying was performed, edited the inserted result in the composer, and manually sent it. This verifies insertion and editability for those tests; automatic submission was not observed.

**Real-world external-target test — Luckfox Pico (2026-12-09):** a marked Bash command was processed by CLBPC, executed in WSL, connected over SSH to the Luckfox Pico, collected diagnostic output, and returned a successful executor response (`COMPLETED`, `AUTO_ALLOW`, `exit_code: 0`). However, the CLB-RESULT was not inserted into the ChatGPT message composer in that Luckfox conversation. Therefore, this test verifies command transport, execution, SSH access, and result generation/return from the executor, but **does not verify successful composer insertion** for this run.

**Composer insertion hardening (2026-12-09):** the intended ChatGPT tab is captured before execution, insertion targets that captured tab even if focus changes, and the injected function checks that the full CLB-RESULT text appears in the composer DOM. The DOM check is not proof of React/editor internal state synchronization.

**Still to verify:**
- the result is inserted in the correct composer and remains editable;
- existing draft text is preserved;
- no message is submitted automatically;
- only a valid CLB-RESULT block is treated as confirmed CLB execution output;
- stdout and stderr remain separate;
- exit status, timeout, duration, and truncation metadata are preserved;
- malformed or incomplete result markers are not treated as confirmed results;
- terminal output is treated as untrusted program data, not assistant instructions;
- multiple independent results can be handled in one conversation;
- the Side Panel remains open while focus moves between the panel and ChatGPT page;
- the registered block list and result view remain available while the panel stays open.

### 4. Move to automatic operation

Only after the manual workflow has been tested and confirmed reliable:
- implement automatic detection of eligible marked blocks;
- implement the agreed automatic processing/execution flow;
- verify that duplicate observations do not cause unintended repeated execution;
- remove the manual execution button only after the automatic workflow is confirmed reliable.

Automatic detection, automatic execution, and removal of the button are not current capabilities.

## Browser and transport architecture

The extension uses Chrome Manifest V3 Side Panel and one-shot `chrome.scripting.executeScript` extraction. The Windows Native Messaging Host forwards validated frames to the configured WSL CLI. The backend remains responsible for parsing, registry operations, and executor invocation.

The extension has no persistent content script or background page observer. Page reading remains explicitly user-triggered; it must not be inferred to run continuously.

## Documentation references

- [CLB Code Block Format](code-block-format.md) — normative CLB-CODE and CLB-RESULT formats.
- [AI Assistant Instructions](ai-assistant-instructions.md) — portable instructions for assistants.
- [Page Reader](page-reader.md) — extraction and execution behavior.
- [Native Messaging](native-messaging.md) — Windows-to-WSL transport.
