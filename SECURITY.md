# Security Policy

## Status

ChatGPT Local Bridge PC is at an early design/scaffolding stage. It is not currently safe or ready for production use. Do not expose a running host to untrusted input.

## Reporting a vulnerability

Please do not publish credentials, private logs, personal data or a working exploit in a public issue. Until a private security reporting channel is configured, contact the repository owner through GitHub and request a private disclosure route.

## Security requirements

- No arbitrary shell execution from protocol messages.
- Deny rules override allow rules.
- Canonicalize paths and re-check symlinks; reject paths escaping configured roots.
- Keep local approvals outside the ChatGPT page and bind them to an immutable request digest.
- Validate operation names, argument schemas, sizes, timeouts and request IDs.
- Never trust source/operator/approval claims supplied in a request payload.
- Redact credentials and tokens from logs.
- Fail closed on invalid configuration or policy errors.
- Treat Goose/model output as untrusted input.
