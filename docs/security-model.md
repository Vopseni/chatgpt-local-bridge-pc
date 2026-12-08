# Security Model

**Status:** this document describes intended security objectives and design controls, not a claim that every control is implemented or independently verified. The current project is a development build. The marked-code execution path is implemented and `EXECUTE_CODE_BLOCK` is currently configured as `AUTO_ALLOW`; a complete interactive approval UI is not implemented. Security hardening and a broader review remain deferred project work.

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
5. Approval-required rule: the target design is to show a local approval request. In the current implementation, the approval UI/lifecycle is not implemented; such a request cannot be completed interactively.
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
- A complete Goose scenario workflow is not currently verified. `EXECUTE_RAW_SHELL` is denied by policy, while the separate marked-code `EXECUTE_CODE_BLOCK` operation currently invokes the Bash executor under its configured `AUTO_ALLOW` decision. Do not conflate these two operations.

## Approval

**Target design:** approval should be local and explicit, display the operation, exact target, meaningful arguments and a digest of the immutable request, expire, be single-use, and never be supplied by a ChatGPT JSON field. **Current status:** the interactive approval UI and complete lifecycle are not implemented.

## Audit

Record request ID, event ID, timestamp, operation, locally determined operator, decision, executor, outcome and duration. Redact credentials, tokens and sensitive file contents. Audit files are local runtime data and must not be committed.

## Known limitations

This design is not a formal security guarantee. Browser DOM structure can change; Native Messaging registration differs by platform; malware or a compromised local account can bypass application-level controls. Production readiness requires code review, threat modelling, adversarial tests and platform-specific validation.
