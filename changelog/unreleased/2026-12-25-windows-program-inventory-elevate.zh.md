# Windows 卸载程序文件清单现已包含 `resources\elevate.exe`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2511](https://github.com/Prism-Shadow/penguin-harness/pull/2511)

[English](2026-12-25-windows-program-inventory-elevate.md)

`packages/desktop/build/windows-program-inventory.cjs` 生成的清单现在会记录 `resources\elevate.exe`。这与 `electron-builder` 在 `afterPack` 之后注入 NSIS 安装包的提权辅助程序一致。

## 细节

- 在打包提权辅助程序的 NSIS 构建中，将 `resources\elevate.exe` 写入 `generated/program-files.txt`。若 `appOutDir` 中已存在同名文件则不重复记录。
- 卸载 PenguinHarness 时现在会一并删除 `resources\elevate.exe` 及其 `resources` 目录，确保程序目录清空并可重装。
- 在 `packages/desktop/test/windows-program-inventory.test.ts` 中新增了单元测试。
