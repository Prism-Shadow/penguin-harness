# Windows installer no longer shows a blank page or freezes after UAC elevation

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **Issue:** [#2502](https://github.com/Prism-Shadow/penguin-harness/issues/2502)

[中文版](2026-12-25-windows-installer-uac-wizard.zh.md)

The Windows assisted installer now hides and blocks the Back button on the program-folder page when the install-mode page was skipped after UAC elevation or via `/allusers` or `/currentuser`, and disables wizard navigation, page controls, and the window close button while checking the data directory across UAC.

## Details

- Hid and disabled the Back button on `PHProgramPage` and blocked `PHProgramOnBack` whenever the install-mode page is skipped, so pressing Back on the first visible page can no longer dismiss Setup or destroy the dialog.
- Added a busy guard (`PHWizardBusyBegin` / `PHWizardBusyEnd`) around interactive `PHRunDataHelper Check` calls on `PHProgramLeave` and `PHLeaveDataPage` to block re-entrant Next, Back, Cancel, and Close actions while `UAC_AsUser_Call` pumps messages.
- Passed `-InputFormat None` to `powershell.exe` and `/TIMEOUT=30000` on `Check` calls in `PHDataHelper`, cleared result registers before `UAC_AsUser_Call`, skipped redundant script re-extraction, and added fallback messages when a check times out or fails to launch.
- Changed interactive `PHCheckExistingDataLocation` failures on `PHProgramLeave` to keep the wizard on the program-folder page (`Abort`) while keeping `SetErrorLevel 2` and `Quit` for silent and update runs.
