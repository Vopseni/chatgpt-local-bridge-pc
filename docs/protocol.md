# Protocol v1 (draft)

Transport: Chrome Native Messaging. Payload: UTF-8 JSON. Each message is one protocol object. Native Messaging framing is handled by the host; protocol JSON is validated independently.

## Request example

```json
{
  "protocol": "clb/1",
  "type": "REQUEST",
  "request_id": "0192f4b8-8b2a-7c31-a9e1-4d6f01a30001",
  "operation": "READ_FILE",
  "target": {
    "resource": "filesystem",
    "path": "/workspace/src/main.c"
  },
  "arguments": {
    "start_line": 1,
    "end_line": 120
  }
}
```

The example path is illustrative. Actual roots are configured locally.

## Response example

```json
{
  "protocol": "clb/1",
  "type": "RESPONSE",
  "request_id": "0192f4b8-8b2a-7c31-a9e1-4d6f01a30001",
  "status": "COMPLETED",
  "decision": "AUTO_ALLOW",
  "result": {
    "encoding": "utf-8",
    "content": "..."
  },
  "error": null
}
```

## Approval response

A request requiring approval returns `WAITING_APPROVAL` with an approval identifier and digest. Approval is performed through a local trusted UI, never by setting a field in the original request.

## Required validation

- Exact protocol version and message type.
- UUID request ID and replay detection.
- Known operation and operation-specific arguments.
- Maximum message and output sizes.
- Path policy and symlink validation.
- Timeout and concurrency limits.

## v1 operation names

Automatic candidates: `PING`, `LIST_FILES`, `READ_FILE`, `SEARCH_TEXT`, `GIT_STATUS`, `SYSTEM_STATUS`.

Approval required: `WRITE_FILE`, `EDIT_FILE`, `APPLY_PATCH`, `DELETE_FILE`, `BUILD`, `FLASH`, `DEPLOY`, `RESTART_SERVICE`, `GOOSE_SCENARIO`.

Denied: `EXECUTE_RAW_SHELL`, unknown operations, attempts to alter policy through ordinary requests.
