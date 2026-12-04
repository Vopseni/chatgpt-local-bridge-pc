# Changelog

## Unreleased

- Added a Windows executable launcher for Chrome Native Messaging; it validates the calling extension origin and forwards raw standard streams to the existing Python host.
- Updated the per-user Windows installer to build and register the executable launcher instead of incorrectly relying on a manifest `args` field.
- Documented the Native Messaging launch contract, Windows installation requirements, and troubleshooting steps.
