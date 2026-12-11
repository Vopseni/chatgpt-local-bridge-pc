# Changelog

## 2026-12-10 — Manual executor output and oversized-result handling

- Confirmed the Bash executor retains up to 64 KiB (65,536 bytes) independently for stdout and stderr, with separate truncation flags. A 400-line test (~47 KB stdout) returned every line from `LIMIT64_LINE_001` through `LIMIT64_LINE_400`, the `LIMIT64_TEST_END` marker, `exit_code: 0`, `timed_out: false`, and both truncation flags false. The exact 64 KiB boundary was intentionally not tested; the configured cap remains the agreed working limit.
- Confirmed oversized-result handling: results over 8,000 Unicode code points are not inserted wholesale into the composer. The overflow instruction is inserted instead; the full result remains in the Side Panel and can be copied sequentially in numbered parts. Each complete part is capped at 8,000 characters; part 1 includes the instruction. Nothing is sent automatically.
- Updated portable AI-assistant instructions to require waiting for all numbered parts, preserving their order and exact fragment boundaries, and verifying the reconstructed CLB-RESULT before analysis. The assistant must not claim access to Side Panel contents it has not received.
- Recorded the current manual workflow as verified; automatic insertion/detection/execution remains a separate next-stage task.


## 2026-12-11 — Combined workflow and guarded auto-send live verification

- Verified **Прочитать и выполнить** in Chrome: the marked block was read and executed, and the result was inserted into the composer without automatic submission; the user sent it manually.
- Verified **Прочитать, выполнить и отправить** in Chrome after the UUID-based composer marker fix: a harmless test command returned `COMPLETED` / `AUTO_ALLOW`, `exit_code: 0`, no timeout, and no truncation; CLB automatically sent the result into the conversation without a manual Send click.
- Confirmed the fix that checks for the unique CLB-RESULT UUID in the composer rather than comparing the entire formatted result, which may have normalized whitespace.
- This confirms the basic success path only. Same-conversation activity prompts, existing-draft Yes/No behavior, changed/closed source tab stops, nonzero exit handling, timeout/technical-error stop, oversized-output stop, and duplicate-send protection remain to be tested live.

## Unreleased

- Added automatic sequential delivery for oversized CLB-RESULT messages in the guarded **Прочитать, выполнить и отправить** workflow. Results are split into Unicode-safe fragments; CLB sends the first part, waits for the exact **«Жду следующую часть»** acknowledgement after each non-final part, and then sends the next. The transfer stops on timeout, changed conversation, unexpected draft text, or missing acknowledgement; unsent parts remain available for manual copying.
- Added Node regression tests for exact payload reconstruction, per-message 8,000-code-point limits, and acknowledgement matching. Live Chrome verification is still pending.

- Added two explicit combined Side Panel workflows while retaining the original Page Reader and per-block Execute controls: **Прочитать и выполнить** and **Прочитать, выполнить и отправить**.
- Bound Page Reader execution to the original tab and explicit ChatGPT conversation ID. Switching tabs/windows during execution is supported; a closed source tab, unknown conversation ID, or changed conversation stops insertion/sending.
- Added metadata-only conversation activity detection. New activity in the same conversation triggers a Yes/No confirmation before the send workflow continues. Existing composer text triggers a separate confirmation; Yes appends the result and sends the combined text, while No leaves the draft unchanged.
- Added guarded sequential execution and automatic-send eligibility checks: every block must return `COMPLETED` / `AUTO_ALLOW`, no outer error, no timeout, and an integer exit code. Nonzero exit codes remain eligible for assistant diagnosis; timeout and technical failures are not auto-sent.
- Results over 8,000 Unicode code points are never auto-sent and continue through the existing overflow-instruction / sequential-copy workflow. A `chrome.storage.session` block-ID guard prevents duplicate automatic sends in the current browser session.
- Live Chrome verification completed on 2026-12-11: **Прочитать и выполнить** successfully read, executed, and inserted a result without sending; **Прочитать, выполнить и отправить** successfully executed a harmless command and automatically sent its CLB-RESULT into the original conversation without a manual Send click. The auto-send test returned `COMPLETED`, `AUTO_ALLOW`, `exit_code: 0`, `timed_out: false`, and no output truncation. The UUID-based pre-send result check passed. Existing manual controls remain in place; broader safeguard/edge-case tests are still pending.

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
