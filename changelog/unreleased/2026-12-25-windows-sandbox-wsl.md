# Fixed Windows WSL sandbox elevation quoting, installer exit sentinel, UTF-16LE stderr, and drive mounts

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `sandbox-wsl`

[中文版](2026-12-25-windows-sandbox-wsl.zh.md)

The Windows WSL sandbox plugin now quotes elevated installer paths with spaces, always writes a numeric exit sentinel when `wsl.exe --install` fails, decodes UTF-16LE `wsl.exe` stderr, and skips unmounted drive letters in bubblewrap.

## Details

- Updated `elevationCommand` in `plugins/sandbox-wsl/src/tasks.ts` to use the full System32 `powershell.exe` path and pass a single MSVC-quoted `-ArgumentList` string so paths under `C:\Program Files` or spaced user profiles do not break UAC elevation.
- Added `-ErrorAction Stop` and a null `ExitCode` guard to `plugins/sandbox-wsl/setup/install-wsl.ps1` so failed `Start-Process` calls still write `PENGUIN-EXIT -1` instead of hanging the poll loop.
- Added `stderrNoticeFilter` in `plugins/sandbox-wsl/src/launch.ts` to decode inbox UTF-16LE `wsl.exe` notices and errors cleanly before passing through Linux UTF-8 stderr.
- Changed exposed Windows drive binds in `plugins/sandbox-wsl/src/profile.ts` from `--ro-bind` to `--ro-bind-try` so unmounted mapped or cloud drives do not abort `bwrap`.
- Updated and added unit tests in `plugins/sandbox-wsl/test/profile.test.ts`.
