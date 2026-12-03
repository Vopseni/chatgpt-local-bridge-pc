# Linux installation (planned)

**Status:** Not implemented.

The Linux profile is intended to use a per-user Chrome Native Messaging host. It must not require root privileges for normal operation.

Planned steps:
1. Install a supported Python runtime.
2. Install the bridge in a user-owned directory.
3. Create a private configuration from the example.
4. Configure explicit workspace roots and denied paths.
5. Register the Native Messaging host manifest for the current user.
6. Install the browser extension and restrict the host manifest to its exact extension ID.
7. Run the test suite and verify that unknown operations are denied.

Exact commands will be added after the Linux host and installer exist.
