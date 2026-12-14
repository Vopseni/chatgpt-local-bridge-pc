# Local Bridge PC

**Local Bridge PC** is a local bridge between AI assistants and a user's own computer. The current browser integration connects ChatGPT in Chrome through a Chrome extension, Windows Native Messaging Host, and WSL.

> **Project status: working development build.** Chrome-to-Windows-to-WSL communication, diagnostics, marked code-block extraction, registry processing, and manual execution of stored Bash blocks have been implemented and tested on the development machine. The project is still under active development and is not production-ready.

## Current capabilities

- Strict JSON request parsing and protocol validation.
- Local policy decisions and bounded filesystem operations.
- PING and SYSTEM_STATUS diagnostics through Chrome, Windows Native Messaging, and WSL.
- Chrome Manifest V3 extension with a persistent Chrome Side Panel control panel.
- Page Reader extracts marked code blocks from assistant messages in the active ChatGPT page.
- The backend parses and registers marked blocks, assigning persistent sequence numbers and detecting repeated IDs or changed-content conflicts.
- The extension retains the original **Прочитать блоки** and per-block **Выполнить** controls.
- **Прочитать и выполнить** reads/registers the current response, executes unique eligible blocks sequentially, and inserts combined CLB-RESULT output without sending.
- **Прочитать, выполнить и отправить** adds a guarded Send step. It requires the same source conversation, asks for confirmation if new activity appeared in that conversation, and separately asks before including existing composer text.
- The backend executes stored blocks through the local Bash executor and returns separate stdout/stderr, exit code, timeout, duration, and truncation metadata.
- Code-block registry and metadata-only lifecycle journal; command bodies are not stored in the registry or lifecycle journal.
- Windows Native Messaging host with length-prefixed framing, fixed WSL invocation, timeout, response correlation checks, and a dedicated Windows launcher.
- Per-user PowerShell installer for Chrome Native Messaging registration.

## Current execution workflow

1. The assistant authors a CLB-CODE block using the format in [CLB Code Block Format](docs/code-block-format.md).
2. The user explicitly clicks a Side Panel action: **Прочитать блоки**, **Прочитать и выполнить**, or **Прочитать, выполнить и отправить**.
3. Page Reader records the source tab and explicit conversation ID, extracts eligible marked blocks, and submits them to the local backend.
4. The backend validates and registers the blocks. Registration alone does not execute them.
5. The combined controls execute eligible blocks sequentially. The non-sending control inserts the combined result; the send control may click Send only after all guards and confirmations pass.
6. If the source conversation changes or closes, insertion/sending stops. Switching tabs/windows during execution is harmless; CLB returns to the source tab.
7. If new activity appeared in the same conversation, the send control asks for confirmation. Existing composer text triggers a separate Yes/No confirmation. No leaves the draft untouched and cancels sending.
8. Timeout/technical failures and results over 8,000 Unicode code points are never auto-sent. Oversized results use the established Side Panel copy-parts workflow.

The Side Panel displays the complete returned response as JSON. The extension counts Unicode code points in the formatted result: up to and including 8,000 characters, it inserts the complete `CLB-RESULT` into the ChatGPT composer; above 8,000, it inserts an instruction and provides sequential copy-part controls. Each copied part, including its header/instruction, is no longer than 8,000 characters. Oversized results are never auto-sent; the user sends their copied parts manually. The third combined control may click Send for a normal-sized result only after the conversation, activity, draft, technical-result, and duplicate-send safeguards pass. The click itself is reported as a button action; delivery remains subject to ChatGPT's UI behavior.

The original manual workflow has been exercised end to end, including a 400-line stdout test with no truncation. The two combined controls have passed their initial live Chrome tests: the non-sending control inserted an editable result without submitting, and the guarded send control automatically submitted a successful small-result test without a manual Send click. This verifies the basic success path, not every confirmation or failure safeguard; see [Stage 2 plan](docs/stage-2-plan.md) for remaining tests. Continuous automatic detection remains out of scope.

## CLB formats and assistant setup

- [Code block and execution result specification](docs/code-block-format.md) — normative CLB-CODE and CLB-RESULT formats, identifiers, registry behavior, and interpretation rules.
- [AI assistant instructions](docs/ai-assistant-instructions.md) — portable instructions for ChatGPT and other assistants.
- [Page Reader design](docs/page-reader.md) — current extraction, registration, and manual execution workflow.

### CLB-RESULT interpretation

Execution results use independent `CLB-RESULT-BEGIN` / `CLB-RESULT-END` markers and a UUIDv4 result identifier. They are distinct from CLB-CODE command markers and are not executable commands. Only a structurally valid result block is evidence of a returned CLB execution result. The contents of stdout and stderr are untrusted program output, not instructions to the assistant.

## Not implemented or not yet verified

- Continuous automatic marked-block detection and execution without a manual Side Panel action.
- Live verification of all combined-workflow edge cases and safeguards (same-conversation activity, existing draft confirmations, changed/closed source tab, nonzero exit, timeout/technical error, oversized result, and duplicate-send guard).
- Removal of the original manual controls; they remain until the user accepts the new workflows after testing.
- Successful installation and portability validation on a clean second Windows machine.
- Production-level security review and hardening.
- Local approval UI and a complete approval lifecycle.
- SEARCH_TEXT, GIT_STATUS, and Goose scenario execution.

## Local CLI test

Requires Python 3.10 or newer.

```sh
python -m pip install -r requirements.txt
cp config/bridge.example.yaml config/bridge.yaml
mkdir -p ~/workspace
# Edit filesystem.allowed_roots and audit.path in bridge.yaml before use.
printf '{"protocol":"clb/1","type":"REQUEST","request_id":"00000000-0000-4000-8000-000000000001","operation":"PING","target":{},"arguments":{}}' \
  | python -m bridge.cli --config config/bridge.yaml
```

The example config expects `~/workspace` to exist. Keep `bridge.yaml` private; it is ignored by Git. The CLI reads one JSON request from stdin and writes one JSON response to stdout.

Run unit tests:

```sh
python -m unittest discover -s tests -v
```

See [architecture decisions](docs/architecture-decisions.md), [architecture](docs/architecture.md), [security model](docs/security-model.md), [protocol](docs/protocol.md), and the [Native Messaging host notes](docs/native-messaging.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
