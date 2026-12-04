# Windows installation

**Status:** The per-user Chrome Native Messaging installer and Windows executable launcher are implemented. The full browser-to-WSL PING must still be verified on the target machine.

See [Windows Chrome Native Messaging Host](native-messaging.md) for the architecture, prerequisites, exact installation command, generated files, and PING verification procedure.

The installer must be run with **Windows PowerShell 5.1** (`powershell.exe`), not PowerShell 7. It compiles the small C# Native Messaging launcher locally with `Add-Type`; no separate compiler download is required.

Do not commit generated files from `%LOCALAPPDATA%\\CLBPC`, including the private host configuration, launcher settings, or generated executable.
