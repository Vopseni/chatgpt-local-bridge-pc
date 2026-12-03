# Troubleshooting

The project is currently a design scaffold. The browser extension, Native Messaging hosts and bridge executors are not implemented, so there are no supported runtime troubleshooting steps yet.

When implementation begins, collect only non-sensitive diagnostics:
- OS and architecture.
- Bridge version and protocol version.
- Native host registration status.
- A redacted error message and request ID.
- Test results from the local self-test command.

Never attach private configuration files, audit logs containing paths or contents, credentials, SSH material or tokens to a public issue.

If a request is denied, do not work around the policy by enabling arbitrary shell execution. Review the local policy and add a narrowly scoped fixed operation only after security review.
