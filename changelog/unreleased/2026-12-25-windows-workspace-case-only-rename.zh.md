# 修复 Windows 工作区仅改大小写重命名报错与尾随反斜杠校验

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `workspace`

[English](2026-12-25-windows-workspace-case-only-rename.md)

在 Windows 等大小写不敏感文件系统上，仅修改大小写重命名文件或目录不再返回 HTTP 409 `target_exists`。

## 细节

- `workspace-files-service.ts` 新增 `isCaseOnlySameEntry`。通过 `readdir` 与 `lstat` 确认源和目标为同一目录项后原地重命名，区分大小写系统仍拒绝覆盖。
- 新增 `endsWithPathSep`，在 Windows 下对尾随反斜杠执行与正斜杠一致的拒绝校验。
- 在 `workspace-files-create-move.test.ts` 新增仅改大小写重命名测试。
