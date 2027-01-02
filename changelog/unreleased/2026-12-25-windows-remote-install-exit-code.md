# Remote Windows installs no longer mask installer failures with `del /q`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `machine`

[中文版](2026-12-25-windows-remote-install-exit-code.zh.md)

Remote Windows installs now propagate a non-zero exit code when the PowerShell installer fails instead of letting the trailing `del /q` reset the command status to zero.

## Details

- Updated `runInstallScriptCommand` in `library/machine/src/commands.ts` to chain the Windows installer with `&& (del /q ... 2>nul & exit /b 0) || (del /q ... 2>nul & exit /b 1)` so the temporary script is cleaned up on both paths while failures stay non-zero.
- Updated command assertions in `library/machine/test/machines.test.ts` and `library/machine/test/machines-push.test.ts`.
