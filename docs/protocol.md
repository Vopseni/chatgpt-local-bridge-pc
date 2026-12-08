# Protocol v1

**Status:** describes the implemented CLB request/response envelope and current operation routing. It is not a claim that every listed operation is enabled in every local configuration.

Transport: Chrome Native Messaging. Payload: UTF-8 JSON. Each message is one protocol object. Native Messaging framing is handled by the host; protocol JSON is validated independently. The Chrome extension currently uses the popup to invoke diagnostics, Page Reader processing, and manual execution of registered code blocks.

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

## Policy decisions and approval status

The response envelope carries a `status`, a `decision`, a `result`, and/or an `error`, correlated by `request_id`. Current decisions include `AUTO_ALLOW`, `REQUIRE_APPROVAL`, and `DENY`.

The backend can identify an operation as requiring approval, but a complete interactive approval UI and approval lifecycle are not implemented. In the current dispatcher, a `REQUIRE_APPROVAL` decision returns `WAITING_APPROVAL` with an explanatory error; do not assume that an approval identifier, trusted UI, or approval completion flow is available. `EXECUTE_CODE_BLOCK` is currently configured as `AUTO_ALLOW` and is invoked manually through the extension's **Выполнить** button after Page Reader registration.

## Required validation

- Exact protocol version and message type.
- UUID request ID and replay detection.
- Known operation and operation-specific arguments.
- Maximum message and output sizes.
- Path policy and symlink validation.
- Timeout and concurrency limits.

## Operation names and current integration

The extension currently uses these operations in its implemented workflow:

- `PING` and `SYSTEM_STATUS` — popup diagnostics;
- `PROCESS_CODE_BLOCK_PAGE` — process marked code blocks extracted by Page Reader, returning registration metadata;
- `EXECUTE_CODE_BLOCK` — retrieve and execute a previously registered block by `block_id`.

The backend also implements configured filesystem operations such as `LIST_FILES` and `READ_FILE`. Availability and authorization are determined by the local dispatcher and policy configuration, not by this document.

Other operation names may appear in policy configuration or historical design documents. Do not infer that an operation is implemented merely because it is listed in a policy category. `SEARCH_TEXT`, `GIT_STATUS`, and a complete Goose scenario workflow are not part of the current verified extension workflow. `EXECUTE_RAW_SHELL` remains a denied operation.
