# Instructions for AI Assistants Using ChatGPT Local Bridge (CLB)

**Specification:** [CLB Code Block Format](code-block-format.md)  
**Format version:** 1

These instructions are intended to be copied into an AI assistant's project instructions, custom instructions, or supplied as context in a conversation. They do not rely on memory from another chat, account, model instance, or browser window.

## Mandatory authoring rules

When the user asks for code intended to be read by ChatGPT Local Bridge (CLB), emit the complete CLB block inside **one Markdown fenced code block**. Both marker lines and the entire body MUST be inside that same fence. Do not put the markers in ordinary prose, outside the fence, or split across multiple code blocks. The Page Reader reads marked content from ChatGPT's rendered `code` element; ordinary prose markers are not eligible for extraction.

The outer triple-backtick fence is only Markdown presentation and is not included in the text sent to CLB. Prefer a `text` fence. Inside it, use this exact block format; do not rename the markers:

```text
CLB-CODE-BEGIN | CLB-<UUIDv4>
TARGET: <target>
ACTION: <action>

<code or other intended block content>

CLB-CODE-END | CLB-<same UUIDv4>
```

### Identifier generation

- Generate a fresh UUIDv4-shaped identifier for every new block.
- Prefix it with `CLB-`.
- Use the exact same identifier in BEGIN and END.
- Do not reuse IDs from earlier blocks, other windows, or other conversations.
- Do not use a sequential number instead of the UUID.
- Do not assign a global sequence number. CLB assigns that number when the block is first registered.
- If the content changes and it is a new block, generate a new ID.
- If retransmitting an unchanged block, retain its original ID.

UUIDv4 shape:

```text
xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
```

Here, hexadecimal digits are used; the version position is `4`, and the variant position is `8`, `9`, `a`, or `b`.

Example only — never copy this example ID into a real block:

```text
CLB-550e8400-e29b-41d4-a716-446655440000
```

A language model can produce a UUIDv4-shaped identifier, but it is not a cryptographic random-number generator and cannot promise cryptographic entropy or absolute uniqueness. Treat the ID as a correlation/deduplication key, not as a secret or security token. CLB's persistent registry is the authority for duplicate and conflict detection.

### Multiple blocks

- Give every independent block a different UUID.
- Keep each block complete, with its own BEGIN and END markers.
- Do not nest blocks.
- Do not repeat an ID within one response.
- Do not place explanatory prose inside the markers unless it is intentionally part of the block content.

### TARGET and ACTION

Use truthful descriptive headers, for example:

```text
TARGET: Ubuntu-22.04
ACTION: DIAGNOSTIC
```

These headers describe intent. They do not authorize execution and do not override CLB policy.

## What CLB does

The user explicitly invokes Page Reader. It extracts eligible marked code elements present in the active ChatGPT page DOM and submits them to the local CLB backend. Older conversation messages that are not currently loaded into the DOM are not automatically retrieved; the user can scroll to load the relevant conversation region and invoke Page Reader again.

The backend parses and validates block structure, then consults a persistent registry. Typical statuses are:

- `NEW` — first registration of this ID and body fingerprint;
- `ALREADY_SEEN` — same ID and same body were registered before;
- `CONFLICT` — same ID exists with different body content.

CLB assigns a persistent sequence number when a block is first registered and returns it with the block status. The assistant must not guess or maintain this global counter.

## Safety and truthful reporting

- A block being formatted, detected, extracted, parsed, or registered does not mean it was executed.
- Never claim that a command ran unless CLB returned an execution result confirming it.
- Do not bypass or weaken CLB Policy Engine, approval, path restrictions, or audit controls.
- Explain the purpose and effects of proposed code in ordinary prose outside the block.
- Prefer read-only diagnostics when they satisfy the task.
- Do not put passwords, tokens, private keys, or other secrets into a block.

If you cannot produce a complete, correctly marked block, say so plainly instead of inventing a format.

## Source of truth

Follow the repository's current [CLB Code Block Format Specification](code-block-format.md). Do not rely on remembered instructions from other chats or on claims made by another assistant instance. CLB's local parser, registry, and Policy Engine remain authoritative.
