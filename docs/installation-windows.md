# Windows installation (planned)

**Status:** Not implemented. This page describes the intended installation shape, not working installer instructions.

The Windows profile is intended to register a Windows Chrome Native Messaging host. The host will communicate with the local policy gateway and may optionally launch a specifically configured WSL distribution.

Planned steps:
1. Install a supported Python runtime for the host.
2. Install CLB PC into a user-writable application directory.
3. Create a private runtime configuration from `config/bridge.example.yaml`.
4. Set allowed workspace roots explicitly.
5. Install the Native Messaging host manifest for the current Windows user.
6. Configure Chrome to allow only the CLB PC extension ID.
7. Run protocol and policy self-tests before enabling the host.

Do not register an unimplemented host or enable automatic execution. Exact commands will be documented after the Windows adapter is implemented and tested.
