# Windows 卸载程序文件清单现已包含 `resources\elevate.exe`

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `desktop`

[English](2026-12-25-windows-program-inventory-elevate.md)

`packages/desktop/build/windows-program-inventory.cjs` 生成的 Windows NSIS 程序文件清单现在会记录 `resources\elevate.exe`，与 `electron-builder` 在 `afterPack` 之后注入 NSIS 安装包的提权辅助程序保持一致。

## 细节

- 在打包器包含提权辅助程序的 NSIS 构建中，将 `resources\elevate.exe` 写入 `generated/program-files.txt`，且当 `appOutDir` 中已存在时不会重复记录。
- 卸载 PenguinHarness 后现在会一并删除 `resources\elevate.exe` 及其 `resources` 目录，确保程序文件夹被清空并可再次安装到同一目录。
- 在 `packages/desktop/test/windows-program-inventory.test.ts` 中新增了单元测试。
