# Hardened Windows program directory validation and UNC path handling

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-program-path-validation.zh.md)

The Windows installer now validates drive prefixes, file collisions, protected system directories, and UNC program paths consistently across NSIS path checks and `windows-data/Setup.ps1`.

## Details

- Updated `PHNormalizePath` in `packages/desktop/build/windows-program-directory.nsh` to trim leading and trailing whitespace, accept forward slashes on drive paths, validate ASCII drive letters via `PathGetDriveNumberW`, and reject triple-backslash UNC prefixes.
- Updated `PHProgramTargetAvailable` in `packages/desktop/build/windows-installer.nsh` to reject paths pointing to an existing file via `GetFileAttributesW`, block installing directly into protected system or user profile roots, and allow reusing a registered `HKCU` install folder when switching to an all-users install.
- Updated `PHCheckOldTarget` to strip surrounding quotes from `InstallLocation`, parse unquoted `UninstallString` arguments, read `DisplayVersion` from the same uninstall key that supplied `UninstallString`, preserve `$OUTDIR`, and pass `-InputFormat None` to `powershell.exe`.
- Updated `packages/desktop/build/windows-data/Setup.ps1` to accept UNC program subdirectories matching the installer wizard while continuing to reject bare UNC share roots and require local drive paths for user data directories.
- Expanded `packages/desktop/test/nsis/program-paths.nsi` and `packages/desktop/test/windows-data-location.ps1`.
