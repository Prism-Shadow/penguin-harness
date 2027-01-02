# Hardened Windows SSH `askpass.cmd` against prompt injection and OEM encoding

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `machine`

[中文版](2026-12-25-windows-ssh-askpass-cmd.zh.md)

The Windows SSH password helper (`askpass.cmd`) now reads the prompt through delayed expansion of `!cmdcmdline!` instead of `%~1`, switches output to UTF-8, and handles empty prompts safely.

## Details

- Replaced `set "question=%~1"` in `library/machine/src/ssh-passwords.ts` with `set "question=!cmdcmdline!"` and `set "question=!question:*askpass.cmd=!"` so quotes or metacharacters in a remote SSH prompt cannot break out and execute shell commands.
- Wrapped the prompt substring checks in `if defined question (...)` and ended the script with `exit /b 0` so an empty prompt or console-less `chcp 65001` does not exit with status 1.
- Added `chcp 65001 >nul 2>&1` so non-ASCII passwords print as UTF-8 instead of the legacy OEM code page.
- Added regression tests in `library/machine/test/machines.test.ts`.
