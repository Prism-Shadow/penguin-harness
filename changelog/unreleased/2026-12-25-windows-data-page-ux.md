# Windows data directory page preserves input on Back, fixes layout, UAC pointer read, and adds Traditional Chinese

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-data-page-ux.zh.md)

The Windows installer's data-directory page now keeps the user's selected mode and entered path across Back navigation, separates the input field from the Browse button, reads the original user's saved data pointer across UAC without BOM artifacts, and displays Traditional Chinese (`zh-TW`) text across custom installer pages.

## Details

- Added `PHDataOnBack` (`${NSD_OnBack}`) with draft state (`$PHDataDraft` / `$PHDataUseOther`) so navigating back to the program-folder page and returning to `PHShowDataPage` restores the user's radio choice and path text.
- Adjusted `PHDataEdit` width from `73%` to `71%` at `x=12u` to leave a gutter before the `Browse...` button at `x=77%`, and checked the `nsDialogs::Create 1018` error return.
- Extracted `PHReadCurrentDataPointer` and invoked it through `UAC_AsUser_Call` when elevated so over-the-shoulder UAC runs read the original user's `.penguin\windows-data-location` instead of the administrator's profile, skipping a UTF-16LE BOM (`0xFF 0xFE`) and stripping trailing `\r`/`\n`.
- Added Traditional Chinese (`1028`) translations for custom wizard pages and prompts in `windows-installer.nsh` and `windows-data-directory.nsh`.
