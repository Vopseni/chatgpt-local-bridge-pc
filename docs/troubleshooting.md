# Troubleshooting

The Windows Native Messaging installer creates a small executable launcher at
`%LOCALAPPDATA%\\CLBPC\\clb-native-host.exe`. Chrome's Native Messaging manifest `path`
must point to this executable, not directly to `python.exe` or `host.py`.

## Chrome reports a Native Messaging connection error

Check these items in order:

1. Confirm the extension calls `chrome.runtime.connectNative("com.clbpc.native_host")`.
2. Confirm the registry key
   `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.clbpc.native_host`
   points to the installed manifest.
3. Confirm the manifest has the supported fields `name`, `description`, `path`,
   `type`, and `allowed_origins`. Its `path` must point to
   `clb-native-host.exe`; do not add an `args` array.
4. Confirm `host-launcher.txt`, `host.py`, `host-config.json`, and the Windows
   Python executable exist in `%LOCALAPPDATA%\\CLBPC`.
5. Re-run `scripts/install-native-host.ps1` from Windows PowerShell 5.1 after
   updating the WSL checkout, then fully restart Chrome.

Chrome passes the extension origin as the first command-line argument to the
native host. On Windows it also passes `--parent-window=<handle>`. The launcher
validates the origin and starts Python with its fixed script and config paths.
The launcher forwards raw stdin/stdout bytes; diagnostic text must never be
written to stdout.

For additional diagnostics on Windows, start Chrome with `--enable-logging`
and inspect the Chrome debug log. See the [official Chrome Native Messaging
troubleshooting guide](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).

## Security and diagnostic data

Collect only non-sensitive diagnostics:
- OS and architecture.
- Bridge and protocol versions.
- Native host registration status.
- A redacted error message and request ID.
- Test results from the local self-test command.

Never attach private configuration files, audit logs containing paths or contents,
credentials, SSH material or tokens to a public issue.

If a request is denied, do not work around the policy by enabling arbitrary shell
execution. Review the local policy and add a narrowly scoped fixed operation only
after security review.
