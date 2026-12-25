# Hardened Windows program directory validation and UNC path handling

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2512](https://github.com/Prism-Shadow/penguin-harness/pull/2512)

[中文版](2026-12-25-windows-program-path-validation.zh.md)

The Windows installer now validates drive prefixes, file collisions, protected system directories, and UNC program paths consistently across NSIS path checks and `windows-data/Setup.ps1`.

## Details

- Updated `PHNormalizePath` in `packages/desktop/build/windows-program-directory.nsh` to trim whitespace, accept forward slashes on drive paths, check ASCII drive letters with `PathGetDriveNumberW`, and reject triple-backslash UNC prefixes.
- Updated `PHProgramTargetAvailable` in `packages/desktop/build/windows-installer.nsh` to reject paths that match an existing file via `GetFileAttributesW` and block protected system or profile roots. It also allows reusing a registered `HKCU` folder when switching to an all-users install.
- Updated `PHCheckOldTarget` to strip quotes from `InstallLocation`, parse unquoted `UninstallString` arguments, read `DisplayVersion` from the matching uninstall key, preserve `$OUTDIR`, and pass `-InputFormat None`.
- Updated `packages/desktop/build/windows-data/Setup.ps1` to accept UNC program subdirectories while rejecting bare share roots and keeping user data directories on local drives.
- Expanded `packages/desktop/test/nsis/program-paths.nsi` and `packages/desktop/test/windows-data-location.ps1`.
