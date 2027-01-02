# Windows plugin installs no longer corrupt npm arguments through `cmd.exe`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugin`

[中文版](2026-12-25-windows-plugin-npm-cmd-escaping.zh.md)

Plugin installs using `npm` from Windows `PATH` now run sibling `node.exe` with `npm-cli.js` directly when available. When falling back to a `.cmd` shim, arguments are escaped for `cmd.exe /d /s /c` with `windowsVerbatimArguments: true`.

## Details

- Added `resolveWindowsPathNpm` in `library/plugin/src/install.ts` to invoke sibling `node.exe` and `node_modules\npm\bin\npm-cli.js` (or direct `.exe`/`.com` shims) without spawning `cmd.exe`.
- Added `escapeWinCmdArg` and `buildNpmSpawn` in `library/plugin/src/install.ts` and `windowsVerbatimArguments` in `library/plugin/src/process-tree.ts` so semver ranges (`^`, `>=`, `||`) and query-string URLs (`&`) cannot be stripped or executed by `cmd.exe`.
- Added unit tests in `library/plugin/test/win32-npm-command.test.ts`.
