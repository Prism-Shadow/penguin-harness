# 修复 Windows 数据迁移正斜杠路径重写与 `\\?\` 前缀转换

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `core`

[English](2026-12-25-windows-data-relocation-paths.md)

Windows 迁移数据目录后，现在能正确重写正斜杠 (`C:/...`) 与大小写不一致的路径。`modelVisiblePath` 也会先去掉 `\\?\` 和 `\\?\UNC\` 前缀再转换斜杠。

## 细节

- `rewrite.ts` 的 `rewriteTextPaths` 会裁剪末尾分隔符。对 Windows 卷路径按大小写不敏感匹配双反斜杠、反斜杠与正斜杠三种写法。
- `model-visible-path.ts` 新增 `stripWindowsExtendedPrefix`。`\\?\C:\...` 与 `\\?\UNC\...` 不再变成无效的 `//?/...`。
- 新增 `windows-data-location` 与 `model-visible-path` 回归测试。
