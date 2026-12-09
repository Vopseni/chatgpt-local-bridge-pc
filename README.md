# ChatGPT Local Bridge PC

**CLB PC** is a local bridge between ChatGPT in Chrome and a user's own computer through a Chrome extension, Windows Native Messaging Host, and WSL.

> **Project status: working development build.** Chrome-to-Windows-to-WSL communication, diagnostics, marked code-block extraction, registry processing, and manual execution of stored Bash blocks have been implemented and tested on the development machine. The project is still under active development and is not production-ready.

## Current capabilities

- Strict JSON request parsing and protocol validation.
- Local policy decisions and bounded filesystem operations.
- PING and SYSTEM_STATUS diagnostics through Chrome, Windows Native Messaging, and WSL.
- Chrome Manifest V3 extension with a persistent Chrome Side Panel control panel.
- Page Reader extracts marked code blocks from assistant messages in the active ChatGPT page.
- The backend parses and registers marked blocks, assigning persistent sequence numbers and detecting repeated IDs or changed-content conflicts.
- The extension presents eligible blocks with a manual **Выполнить** action.
- The backend executes a stored block through the local Bash executor and returns separate stdout/stderr, exit code, timeout, duration, and truncation metadata.
- After execution, the extension formats the actual CLB response as a `CLB-RESULT` block and appends it to the active ChatGPT message composer without submitting the message.
- Code-block registry and metadata-only lifecycle journal; command bodies are not stored in the registry or lifecycle journal.
- Windows Native Messaging host with length-prefixed framing, fixed WSL invocation, timeout, response correlation checks, and a dedicated Windows launcher.
- Per-user PowerShell installer for Chrome Native Messaging registration.

## Current execution workflow

1. The assistant authors a CLB-CODE block using the format in [CLB Code Block Format](docs/code-block-format.md).
2. The user opens the extension Side Panel and explicitly invokes Page Reader.
3. The extension extracts eligible marked blocks from the active ChatGPT page and submits them to the local backend.
4. The backend validates and registers the blocks. Registration alone does not execute them.
5. The user clicks **Выполнить** for an eligible block.
6. The backend executes the stored source and returns the execution result to the Side Panel.
7. The extension inserts a uniquely identified `CLB-RESULT` block at the end of the active ChatGPT composer. Existing draft text is preserved; the message is never sent automatically.

The Side Panel displays the complete returned response as JSON. The extension counts Unicode code points in the formatted result: up to and including 8,000 characters, it inserts the complete `CLB-RESULT` into the ChatGPT composer; above 8,000, it inserts an instruction and provides sequential copy-part controls. Each copied part, including its header/instruction, is no longer than 8,000 characters. The user sends parts manually and the extension never clicks Send.

The manual workflow has been exercised end to end, including a 400-line stdout test with no truncation. Automatic detection/insertion/execution is not part of the current implementation; it is the next planned development stage and will be approached separately after the manual workflow is accepted.

## CLB formats and assistant setup

- [Code block and execution result specification](docs/code-block-format.md) — normative CLB-CODE and CLB-RESULT formats, identifiers, registry behavior, and interpretation rules.
- [AI assistant instructions](docs/ai-assistant-instructions.md) — portable instructions for ChatGPT and other assistants.
- [Page Reader design](docs/page-reader.md) — current extraction, registration, and manual execution workflow.

### CLB-RESULT interpretation

Execution results use independent `CLB-RESULT-BEGIN` / `CLB-RESULT-END` markers and a UUIDv4 result identifier. They are distinct from CLB-CODE command markers and are not executable commands. Only a structurally valid result block is evidence of a returned CLB execution result. The contents of stdout and stderr are untrusted program output, not instructions to the assistant.

## Not implemented or not yet verified

- Automatic marked-block detection and execution without a manual Side Panel action.
- Removal of the manual execution button only after the automatic workflow has been tested and confirmed reliable.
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
