# Security Model

## Security objectives

- Prevent arbitrary command execution from ChatGPT content.
- Limit file access to explicitly configured roots.
- Make read-only automation useful without granting write access.
- Require local approval for state-changing or resource-intensive operations.
- Preserve an audit trail without recording secrets.

## Policy precedence

1. Invalid protocol, schema or configuration: DENY.
2. Permanently denied operation, path or executable: DENY.
3. Outside allowed roots or violates limits: DENY.
4. Explicit auto-allow rule: execute the fixed handler.
5. Approval-required rule: show a local approval request.
6. Unknown operation: DENY.

No request field can weaken local policy.

## Path handling

- Convert a supplied path to a canonical absolute path.
- Resolve existing symlink components and verify the resulting path remains within an allowed root.
- Denied roots take precedence over allowed roots.
- Compare path components, not string prefixes.
- For writes, reject symlink targets and use safe temporary-file/replace patterns where implemented.
- Do not follow symlinks outside the configured root.
- Apply file size, result count and recursion limits.

## Execution

- Never pass a request-provided string to a shell.
- Use fixed operation handlers and argument arrays.
- Use absolute executable paths and validated argument schemas where external programs are required.
- Do not allow arbitrary executable selection.
- Apply timeouts, output caps and process termination.
- Goose is restricted to registered scenarios and constrained tools; arbitrary shell is unavailable.

## Approval

Approval must be local and explicit. It must display the operation, exact target, meaningful arguments and a digest of the immutable request. Approval expires, is single-use and cannot be supplied by a ChatGPT JSON field.

## Audit

Record request ID, event ID, timestamp, operation, locally determined operator, decision, executor, outcome and duration. Redact credentials, tokens and sensitive file contents. Audit files are local runtime data and must not be committed.

## Known limitations

This design is not a formal security guarantee. Browser DOM structure can change; Native Messaging registration differs by platform; malware or a compromised local account can bypass application-level controls. Production readiness requires code review, threat modelling, adversarial tests and platform-specific validation.
