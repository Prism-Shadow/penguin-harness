# Hardened Windows update process enumeration and `taskkill` fallback

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-desktop-process-drain.zh.md)

Windows update process draining now invokes System32 PowerShell with a clean `PSModulePath` and strict error handling, matches `\\?\` paths, and avoids misclassifying transient `taskkill` errors as access denied.

## Details

- Updated `packages/desktop/src/process-table.ts` to call `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` with `-InputFormat None`, cleared case-variants of `PSModulePath`, `$ErrorActionPreference = 'Stop'`, and `$ProgressPreference = 'SilentlyContinue'`, and stripped `\\?\` and `\\?\UNC\` prefixes during Windows path matching.
- Updated `packages/desktop/src/process-signals.ts` to call `%SystemRoot%\System32\taskkill.exe` and fall back to `signalProcess(pid, "SIGKILL")` on non-128 errors so only a real `EPERM` reports `"denied"`.
- Updated and extended unit tests in `packages/desktop/test/process-table.test.ts`.
