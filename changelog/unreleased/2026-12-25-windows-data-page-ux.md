# Windows data directory page preserves input on Back, fixes layout, UAC pointer read, and adds Traditional Chinese

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2513](https://github.com/Prism-Shadow/penguin-harness/pull/2513)

[中文版](2026-12-25-windows-data-page-ux.zh.md)

The Windows installer's data-directory page now preserves user input across Back navigation and separates the path field from the Browse button. It also reads the original user's data pointer across UAC without BOM artifacts and adds Traditional Chinese (`zh-TW`) copy.

## Details

- Added `PHDataOnBack` (`${NSD_OnBack}`) with `$PHDataDraft` and `$PHDataUseOther` so returning to `PHShowDataPage` restores the radio choice and entered path.
- Adjusted `PHDataEdit` width from `73%` to `71%` at `x=12u` to leave a gutter before the Browse button at `x=77%`, and checked `nsDialogs::Create 1018` for `error`.
- Extracted `PHReadCurrentDataPointer` and called it via `UAC_AsUser_Call` when elevated so over-the-shoulder UAC reads the original user's `.penguin\windows-data-location`. Skipped a UTF-16LE BOM (`0xFF 0xFE`) and stripped trailing `\r` and `\n`.
- Added Traditional Chinese (`1028`) copy for custom wizard pages and prompts in `windows-installer.nsh` and `windows-data-directory.nsh`.
