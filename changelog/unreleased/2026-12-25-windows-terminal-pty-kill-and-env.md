# Fixed Windows PTY `kill(signal)` failure, env casing duplicates, and `~\` home expansion

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `terminal`

[中文版](2026-12-25-windows-terminal-pty-kill-and-env.zh.md)

Stopping a Windows terminal session with a signal argument no longer fails inside `node-pty`, terminal environments deduplicate case-variant Windows keys, and `~\` paths expand to the user's home directory.

## Details

- Added `killPtyProcess` in `library/terminal/src/session.ts` so Windows calls `pty.kill()` without a POSIX signal argument (avoiding `WindowsTerminal.kill(signal)` throwing and leaving the ConPTY process alive).
- Updated `buildTerminalEnv` in `library/terminal/src/session.ts` and `withPathFirst` in `library/terminal/src/shell-startup.ts` to merge Windows environment keys case-insensitively and strip any casing of `NODE_OPTIONS`.
- Updated `expandHomePath` in `library/terminal/src/session.ts` to expand `~\...` paths on Windows.
- Added unit tests in `library/terminal/test/terminal.test.ts`.
