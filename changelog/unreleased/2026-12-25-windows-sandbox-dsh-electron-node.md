# Set `ELECTRON_RUN_AS_NODE=1` when `sandbox-dsh` invokes `process.execPath`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `sandbox-dsh`

[中文版](2026-12-25-windows-sandbox-dsh-electron-node.zh.md)

The DSH sandbox adaptor now returns `env: { ELECTRON_RUN_AS_NODE: "1" }` whenever DSH wraps a command with `process.execPath`, preventing the Windows Desktop App from launching a GUI Electron instance instead of running the Node runner script.

## Details

- Added `dshRunnerEnv` in `plugins/sandbox-dsh/src/index.ts` and included it in `ConfinedArgv` when `confined.argv[0]` matches `process.execPath` (case-insensitively on Windows).
- Added unit tests in `plugins/sandbox-dsh/test/windows-shells.test.ts`.
