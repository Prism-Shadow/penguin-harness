# Windows installer no longer shows a blank page or freezes after UAC elevation

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2510](https://github.com/Prism-Shadow/penguin-harness/pull/2510)
- **Issue:** [#2502](https://github.com/Prism-Shadow/penguin-harness/issues/2502)

[中文版](2026-12-25-windows-installer-uac-wizard.zh.md)

The Windows installer now hides and blocks Back on the program-folder page when the install-mode page was skipped. While checking the data folder across UAC, it also locks wizard buttons, page controls, and the close button.

## Details

- Hid and disabled Back on `PHProgramPage` and blocked `PHProgramOnBack` whenever UAC elevation or `/allusers` or `/currentuser` skipped the install-mode page.
- Added `PHWizardBusyBegin` and `PHWizardBusyEnd` around interactive `PHRunDataHelper Check` calls on `PHProgramLeave` and `PHLeaveDataPage` so `UAC_AsUser_Call` cannot re-enter Next, Back, Cancel, or Close.
- Passed `-InputFormat None` to `powershell.exe` and `/TIMEOUT=30000` to `Check` calls in `PHDataHelper`. Cleared `$0` and `$4` before `UAC_AsUser_Call`, skipped redundant script extraction, and added fallback messages on timeout or launch errors.
- Changed interactive `PHCheckExistingDataLocation` failures on `PHProgramLeave` to `Abort` on the current page. Silent and update runs still exit with `SetErrorLevel 2` and `Quit`.
