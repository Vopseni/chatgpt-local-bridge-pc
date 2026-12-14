# Contributing

Thanks for your interest in Local Bridge PC.

## Current stage

The project is an architecture and protocol draft. Before implementation, contributions should focus on threat modelling, protocol review, portability and test design. Do not describe planned features as implemented.

## Rules

- Never add credentials, private keys, access tokens, personal logs or machine-specific configuration.
- Do not commit `bridge.yaml`, `scenarios.yaml`, runtime logs or approval records.
- Keep examples generic and portable. Use placeholders or paths under a generic workspace.
- Do not add an operation that executes arbitrary shell input.
- Every new operation must define its schema, default policy, limits, threat analysis and tests.
- Security-sensitive changes require tests for denial cases as well as successful cases.

## Proposed workflow

1. Open an issue describing the problem and security implications.
2. Keep changes focused and document any protocol changes.
3. Add tests for malformed input, policy bypass attempts, path traversal and symlink escapes where relevant.
4. Update the changelog.
5. Submit a pull request with a concise test report.

## Style

Prefer small modules, explicit types, deterministic behavior, bounded resource use and clear error handling.
