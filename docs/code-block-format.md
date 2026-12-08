# CLB Code Block Format Specification

**Status:** normative project specification  
**Applies to:** ChatGPT Local Bridge PC (CLB PC)  
**Format version:** 1  
**Audience:** assistant authors, extension and backend developers

## 1. Purpose and trust boundary

A CLB code block is a text container that the explicitly invoked Chrome Page Reader can extract from an assistant response and submit to the local CLB backend.

Detection, extraction, parsing, validation, and registration do **not** execute the block. Execution, when supported, is a separate operation governed by the CLB Policy Engine and any required user approval.

This specification defines the authoring convention and the validation boundary. The assistant is not trusted to enforce security policy. The local parser, registry, and Policy Engine remain authoritative.

## 2. Canonical block syntax

Every newly authored block MUST be emitted as **one Markdown fenced code block** in the assistant's response. The `CLB-CODE-BEGIN` and `CLB-CODE-END` lines MUST both be inside that same fenced code block. Do not emit the markers as ordinary prose outside a code block, and do not split the markers and body across multiple code blocks. This is required because the Chrome Page Reader extracts marked content from ChatGPT's rendered `code` elements.

The outer Markdown fence (three backticks) is presentation syntax only; it is not part of the text submitted to CLB. Prefer a `text` fence. The contents inside that fence MUST use this structure:

```text
CLB-CODE-BEGIN | CLB-<UUIDv4>
TARGET: <target>
ACTION: <action>

<block body>

CLB-CODE-END | CLB-<same UUIDv4>
```

Requirements:

- Each marker occupies its own line.
- The identifier is identical in BEGIN and END.
- The block body is the text between the marker lines.
- No explanatory prose is placed inside the block unless it is intentionally part of the body.
- Blocks MUST NOT be nested.
- Each independent block MUST have its own identifier.
- Multiple blocks in one assistant response MUST have different identifiers.

## 3. Identifier convention

For every newly authored block, the assistant MUST provide a UUID version 4 identifier with the project prefix `CLB-`.

Canonical shape:

```text
CLB-xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
```

The UUID text uses hexadecimal characters; the version nibble is `4`; the variant nibble is one of `8`, `9`, `a`, or `b`.

Example (illustrative only; do not reuse):

```text
CLB-550e8400-e29b-41d4-a716-446655440000
```

Authoring rules:

1. Generate a fresh UUIDv4-shaped identifier for every new block.
2. Never reuse an identifier from an earlier block or another independent block.
3. Copy the exact same identifier into both markers.
4. Do not put a sequence number in place of the UUID.
5. Do not attempt to assign the global CLB sequence number. The local registry assigns that number on first registration.
6. If a new block is needed after changing a previously authored block, use a new identifier.
7. A literal retransmission of an unchanged block may retain its identifier; the registry will classify it as already seen.

**Randomness limitation:** a language model can author a syntactically valid UUIDv4-shaped value, but its text generation is not a cryptographic random-number generator and cannot guarantee entropy or global uniqueness. The identifier is a correlation/deduplication key, not a security credential. The local registry detects repeated IDs and changed-content conflicts. A future CLB-generated identifier workflow may strengthen uniqueness without relying on model-generated randomness.

## 4. Sequence numbering

The assistant does not maintain a global counter and MUST NOT invent a block sequence number.

On first successful registration, CLB assigns and persists a monotonically increasing local sequence number associated with the block ID. The sequence number is CLB metadata; it need not appear in the assistant-authored markers. Page Reader returns the sequence alongside each block's ID and status, and the metadata-only lifecycle journal records it.

The registry is authoritative for the sequence. Separate browser windows, tabs, conversations, and assistant instances share the local CLB registry for that user installation. Allocation is performed while holding the registry's cross-process lock, so concurrent registrations receive distinct numbers.

The registry migrates the existing version-1 format to version 2. Existing entries are assigned numbers in ascending `first_seen` timestamp order; if timestamps are equal, block ID is used as a stable tie-breaker. This reconstructs the best available order from the metadata already stored. New entries continue from the next number.

## 5. TARGET and ACTION headers

The recommended headers describe intended context and purpose:

```text
TARGET: Ubuntu-22.04
ACTION: DIAGNOSTIC
```

They are descriptive metadata, not authorization. They do not grant permission to execute commands or bypass policy.

The current parser treats the content between the markers as opaque text and does not independently validate TARGET or ACTION values. Do not claim otherwise.

## 6. Page Reader and DOM scope

The Page Reader is explicitly invoked by the user. It extracts marked code elements available in the active ChatGPT page DOM at invocation time.

ChatGPT may virtualize conversation history. Messages not currently present in the DOM are not extracted. The user controls which conversation region is loaded by scrolling. Page Reader does not silently fetch or traverse the entire conversation history.

Only marked blocks in assistant turns are eligible. Ordinary prose and user-authored code are not submitted as CLB blocks.

## 7. Registry outcomes

The persistent registry associates a block ID with a SHA-256 fingerprint, a stable sequence number, and lifecycle metadata. It stores metadata only, never block bodies.

- `NEW`: this ID and body fingerprint have not previously been registered.
- `ALREADY_SEEN`: this ID is already registered with the same body fingerprint.
- `CONFLICT`: this ID exists but the submitted body fingerprint differs.

A conflict MUST NOT be bypassed by resending changed content with the same ID. Give changed/new content a fresh identifier.

A validated/registered block has not thereby been submitted for execution or executed.

## 8. Parser compatibility and validation

The current backend parser accepts the established CLB identifier grammar for backward compatibility; it does not yet require every parsed ID to be UUIDv4. New assistant-authored blocks MUST follow the UUIDv4 convention in this specification.

The backend independently checks marker structure, matching BEGIN/END IDs, duplicate IDs within a page, nested or malformed markers, unmatched markers, block count, and size limits. Ambiguous or malformed input fails closed.

Do not infer that a block is safe merely because it parses. Parsing is structural validation, not code review or execution authorization.

## 9. Security requirements

Assistants MUST:

- explain the purpose and material effects of proposed code outside the block;
- avoid presenting extraction or validation as execution;
- never claim execution succeeded without a corresponding CLB result;
- never instruct users to bypass the Policy Engine or approval requirements;
- use diagnostic/read-only actions when that is sufficient;
- avoid embedding secrets or credentials in block bodies.

CLB MUST remain responsible for local policy decisions, path restrictions, execution authorization, and audit behavior. Assistant instructions are not a security boundary.

## 10. Versioning

This document is the authoritative format specification. Changes to marker syntax, identifier conventions, header semantics, or parser limits should be reflected here and in the assistant instructions. Keep the assistant instructions aligned with this specification.

