# Restored desktop window and server after async Windows updater launch errors

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-desktop-updater-recovery.zh.md)

When launching a verified Windows NSIS installer fails after closing windows and stopping the server, the desktop app now restores the window and server. Tray and notification clicks no longer reopen windows mid-drain.

## Details

- Caught synchronous errors from `super.quitAndInstall` inside `WindowsUpdater.installVerified` (`windows-updater.ts`), resetting `quitAndInstallCalled` and dispatching the error event.
- Updated `updater.ts` so any updater error while `installPrepared` is active calls `installGate.restore()` and settles UI status instead of falling through to `"check"` handling.
- Added `quitting || draining` guards to `showMainWindow` and `navigateMainWindow` in `main.ts`.
- Added recovery tests in `update-install-gate.test.ts` and `windows-updater.test.ts`.
