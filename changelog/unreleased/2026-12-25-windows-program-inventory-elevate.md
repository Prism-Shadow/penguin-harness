# Windows uninstaller inventory now includes `resources\elevate.exe`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-25-windows-program-inventory-elevate.zh.md)

The Windows NSIS program file inventory generated in `packages/desktop/build/windows-program-inventory.cjs` now records `resources\elevate.exe`, matching the helper that `electron-builder` injects into the NSIS archive after `afterPack`.

## Details

- Added `resources\elevate.exe` to `generated/program-files.txt` for NSIS builds when the packager ships the elevation helper, without duplicating it if already present in `appOutDir`.
- Uninstalling PenguinHarness now removes `resources\elevate.exe` and its parent `resources` directory so the program folder is cleaned up and can be reused on reinstall.
- Added unit tests in `packages/desktop/test/windows-program-inventory.test.ts`.
