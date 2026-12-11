# Stage 2 — ChatGPT Page Integration and Local Execution

**Project:** ChatGPT Local Bridge PC (CLB PC)  
**Status:** The controlled manual workflow is implemented and practically verified. Both user-triggered combined workflows have passed their initial live Chrome tests: read + execute + insert, and read + execute + guarded auto-send. The basic auto-send success path is confirmed with a successful small-output command and no manual Send click. Broader confirmation/failure safeguards still require live tests. Automatic page observation remains out of scope. The executor's 64 KiB per-stream cap was exercised with a ~47 KB stdout test; exact boundary testing is intentionally deferred.  
**Started:** 2026-12-04  
**Prerequisite:** [Stage 1 completion](stage-1-completion.md)

## Objective

Provide a usable workflow between ChatGPT and the local WSL executor through the Chrome extension. Keep all execution explicitly user-triggered, and add a guarded combined flow without introducing continuous page observation or autonomous block discovery.

## Current implementation

- Chrome Manifest V3 extension using Chrome Side Panel for a persistent control panel.
- The toolbar action opens the Side Panel; the interface no longer uses the short-lived action popup.
- One-shot Page Reader extraction from eligible assistant messages on supported ChatGPT HTTPS origins.
- Backend parsing and registration of marked CLB-CODE blocks.
- Persistent block registry with fingerprints, sequence numbers, and duplicate/conflict detection.
- Manual **Выполнить** button for eligible registered blocks (retained).
- Combined **Прочитать и выполнить** action: reads/registers the current assistant response and executes unique eligible blocks sequentially, then inserts combined CLB-RESULT output without sending.
- Combined **Прочитать, выполнить и отправить** action: uses the same sequential execution but may send only after conversation identity, activity, composer draft, technical-result, size, and duplicate-send guards pass.
- Page Reader records the source tab ID, explicit ChatGPT `/c/<id>` conversation identity, and metadata-only activity fingerprint. If the conversation identity is unavailable or changes, insertion/sending fails closed.
- The extension returns focus to the source tab/window before composer insertion and checks the same conversation again immediately before Send.
- If new activity appeared in the same conversation since Page Reader, the user must confirm before proceeding. Existing composer text triggers a separate Yes/No confirmation; No leaves the draft unchanged.
- Auto-send requires every execution to return `COMPLETED` / `AUTO_ALLOW`, no outer error, no timeout, and an integer exit code. Nonzero exit codes remain eligible for sending; timeout and technical failures are not.
- Results over 8,000 Unicode code points are automatically split and sent sequentially only by the explicit guarded auto-send action. Each next part waits for the exact assistant acknowledgement; non-sending and technical-failure paths retain manual copy-parts.
- A persistent `chrome.storage.local` guard prevents automatic re-sending of a block ID across Side Panel reloads and full Chrome restarts. IDs are stored locally on the user's device.
- `EXECUTE_CODE_BLOCK` retrieves the stored source, checks it against the registered block, and invokes the Bash executor.
- Executor response includes stdout, stderr, exit code, timeout state, truncation flags, and duration. Each stream is capped independently at 64 KiB (65,536 bytes).
- Side Panel displays the full returned native response. Composer insertion uses an 8,000-character threshold: at or below the threshold, the full structured CLB-RESULT is inserted; above it, an overflow instruction is inserted and the full result remains available in the Side Panel. The user can copy sequential numbered parts; each complete message (including instruction/header) is at most 8,000 Unicode code points. Oversized results are never auto-sent. The non-sending control does not submit; the third combined control may click Send only after all guards and confirmations pass.

## Agreed implementation order

### 1. Finish the controlled manual workflow

- Keep Page Reader invocation explicit.
- Keep execution under the user's control through the **Выполнить** button.
- Verify extraction, registration, execution, and returned output.
- Test successful commands, nonzero exit codes, stderr output, timeouts, truncated output, and repeated execution.

### 2. Structured result return to ChatGPT (implemented; basic end-to-end verification passed)

**Large-output handling (implemented):** the extension counts Unicode characters in the complete formatted CLB-RESULT. Results up to and including 8,000 characters are inserted in full. Larger results remain available in the Side Panel, while the composer receives an instruction asking the assistant to request the output from the user in sequential chunks of at most 8,000 characters. The instruction explicitly avoids implying that the assistant can access the omitted Side Panel content. Sequential part copying was end-to-end verified with a 7-part result; every copied part is limited to 8,000 Unicode code points. The assistant instructions require waiting for all parts before analysis.

- Format each execution response as an independent `CLB-RESULT-BEGIN` / `CLB-RESULT-END` block.
- Use a fresh UUIDv4 result identifier for every execution result. It is independent of the command `block_id`.
- Preserve the outer CLB response metadata and the executor's actual result fields.
- Append the formatted result to the normal ChatGPT message composer, preserving any existing draft.
- The non-sending workflow must not submit the message. The guarded send workflow may click the Send button only after the user explicitly chose that action and all safeguards passed.
- Ensure ordinary assistant prose remains distinguishable from terminal output.

The normative result format and assistant interpretation rules are in [CLB Code Block Format](code-block-format.md), section 11, and [AI Assistant Instructions](ai-assistant-instructions.md).

### 3. Verify the complete manual cycle

**Live local tests (2026-12-10 and 2026-12-11):** the manual result-return path inserted a valid CLB-RESULT into the composer; the user confirmed it was editable and manually sent it. On 2026-12-11, the combined non-sending control was also verified to read, execute, and insert without submitting. The combined guarded-send control was then verified with a harmless command: it returned `COMPLETED`, `AUTO_ALLOW`, `exit_code: 0`, `timed_out: false`, and no truncation, and the user confirmed that CLB automatically sent the CLB-RESULT into the conversation without a manual Send click.

**Real-world external-target test — Luckfox Pico (2026-12-09):** a marked Bash command was processed by CLBPC, executed in WSL, connected over SSH to the Luckfox Pico, collected diagnostic output, and returned a successful executor response (`COMPLETED`, `AUTO_ALLOW`, `exit_code: 0`). However, the CLB-RESULT was not inserted into the ChatGPT message composer in that Luckfox conversation. Therefore, this test verifies command transport, execution, SSH access, and result generation/return from the executor, but **does not verify successful composer insertion** for this run.

**Composer insertion hardening (2026-12-09):** the intended ChatGPT tab is captured before execution, insertion targets that captured tab even if focus changes, and the injected function checks that the full CLB-RESULT text appears in the composer DOM. The DOM check is not proof of React/editor internal state synchronization.

**Verified manual behavior:**
- the result is inserted into the correct composer and remains editable;
- the user can manually send the prepared text in the original manual workflow; the new combined auto-send behavior is not yet live-verified;
- stdout and stderr are separate and execution metadata is retained;
- successful, nonzero-exit, timeout, and oversized-output cases were exercised;
- a 400-line (~47 KB) stdout test returned all 400 lines and the final marker, with `stdout_truncated: false`, `stderr_truncated: false`, `exit_code: 0`, and `timed_out: false`;
- the oversized-result workflow copied all seven numbered parts, preserving split-line continuations and the complete final JSON;
- the persistent Side Panel remains open while focus moves between it and the ChatGPT page.

**Deferred / not boundary-tested:**
- exact 65,536-byte cap boundary; current agreed cap remains 64 KiB independently per stream;
- broader ChatGPT composer DOM variants and multiple simultaneous result blocks;
- full malformed-result adversarial test matrix.

### 4. Controlled combined workflows — basic success paths live-verified; safeguard matrix pending

The following two explicit user actions have been added alongside the existing controls:
- **Прочитать и выполнить** — read/register the current response, execute eligible blocks sequentially, and insert the combined result without sending.
- **Прочитать, выполнить и отправить** — same flow, with guarded Send behavior. A changed conversation ID stops insertion/sending. New activity in the same conversation and existing composer text each require confirmation. Timeout/technical failures and oversized results are not auto-sent. A session-scoped block-ID guard prevents duplicate automatic sends.

Live verification completed on 2026-12-11:
- **Прочитать и выполнить:** a harmless test block was read and executed; its result was inserted, and the user manually sent it.
- **Прочитать, выполнить и отправить:** a harmless test block returned `COMPLETED` / `AUTO_ALLOW`, `exit_code: 0`, no timeout, and no truncation. The user confirmed the result appeared in the conversation automatically, without pressing Send manually.
- The first auto-send attempt had stopped because the pre-send guard compared the complete formatted result text. The guard was corrected to check the unique CLB-RESULT UUID in the composer; the subsequent live test passed.

Remaining live tests:
1. Same-conversation activity confirmation (Yes and No).
2. Changed conversation and closed source tab (must stop with no insertion/send).
3. Switching tabs/windows during execution (must return to source tab).
4. Existing composer text (Yes appends and sends; No leaves draft untouched).
5. Nonzero exit code (send allowed), timeout/technical failure (no send), and >8,000-character output (no auto-send).
6. Duplicate-send guard.
7. Keep all existing manual controls until the user accepts the new workflows.

Continuous page observation and automatic discovery remain out of scope.

## Browser and transport architecture

The extension uses Chrome Manifest V3 Side Panel and one-shot `chrome.scripting.executeScript` extraction. The Windows Native Messaging Host forwards validated frames to the configured WSL CLI. The backend remains responsible for parsing, registry operations, and executor invocation.

The extension has no persistent content script or background page observer. Page reading remains explicitly user-triggered; it must not be inferred to run continuously.

## Documentation references

- [CLB Code Block Format](code-block-format.md) — normative CLB-CODE and CLB-RESULT formats.
- [AI Assistant Instructions](ai-assistant-instructions.md) — portable instructions for assistants.
- [Page Reader](page-reader.md) — extraction and execution behavior.
- [Native Messaging](native-messaging.md) — Windows-to-WSL transport.


### 5. Automatic sequential delivery for oversized results (implemented; live verification pending)

- Added a dedicated result-transfer module that splits the exact CLB-RESULT payload into 7,000-code-point fragments and keeps every complete message below 8,000 Unicode code points.
- The first message carries the transfer protocol and part 1. It instructs ChatGPT to wait and respond exactly **«Жду следующую часть»** after every non-final part.
- The extension sends only one part at a time. It checks that the acknowledgement appears after the corresponding part in the original conversation and that response generation has stopped before sending the next part.
- The existing source-tab/conversation safeguards remain active. New conversation activity or a non-empty composer during transfer stops the sequence. Duplicate block IDs are persistently claimed before part 1.
- If acknowledgement is not detected within 180 seconds or any safety check fails, the extension stops; unsent fragments remain available through the existing manual copy control.
- The non-sending workflow and timeout/technical-failure fallback remain unchanged.
- Node regression tests cover exact payload reconstruction, Unicode-safe boundaries, the 8,000-code-point message cap, and acknowledgement matching.
- This is implemented on a feature branch and must pass CI and live Chrome testing before it is treated as verified.
