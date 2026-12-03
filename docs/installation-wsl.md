# Windows + WSL installation (planned)

**Status:** Not implemented.

The initial development target is Windows 10, Chrome and WSL. The Windows Native Messaging host is expected to invoke a configured WSL distribution using a fixed launch command. The distribution name must be explicitly configured and verified; do not assume a generic default.

The host must not accept a distribution name, executable path or shell command from an incoming ChatGPT request. The WSL target and executable are local administrator configuration.

Planned validation:
- Confirm the exact installed distribution name with the local WSL tooling.
- Confirm the bridge path is accessible to the selected distribution.
- Confirm the Windows host launches only the configured entry point.
- Confirm paths are validated inside the WSL filesystem and cannot escape allowed roots.
- Confirm all state-changing operations remain approval-gated.

No deployment script is provided until these properties are implemented and tested.
