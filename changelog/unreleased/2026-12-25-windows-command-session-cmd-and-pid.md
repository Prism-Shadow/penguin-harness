# Fixed Windows `cmd.exe` quoted command execution, PID-reuse kills, and confiner env casing

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-25-windows-command-session-cmd-and-pid.zh.md)

Windows `cmd.exe` command sessions now pass quoted commands with `windowsVerbatimArguments: true`, skip delayed `taskkill` runs on exited PIDs, and merge confiner environment overrides case-insensitively.

## Details

- Added `prepareCommandSpawn` in `packages/core/src/environment/tools/command/session.ts` so direct Windows `cmd.exe /d /s /c` invocations wrap the command string in outer quotes and enable `windowsVerbatimArguments: true`, keeping inner double quotes intact.
- Guarded Windows `signalGroup` and `killTreeWindows` with `!this.exited` and stopped scheduling the 1 s `SIGKILL` escalation timer on Windows so `taskkill /t /f` cannot target a recycled PID after the child exits.
- Merged `confined.env` through `mergeEnvLayers` so case-variant Windows keys such as `Path` and `PATH` do not duplicate.
- Added unit tests in `packages/core/test/exec-session.test.ts`.
