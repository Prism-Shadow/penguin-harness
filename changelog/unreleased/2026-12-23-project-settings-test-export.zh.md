# project 包导出测试所引用的对话默认设置组件

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `library/project`, `ci`

[English](2026-12-23-project-settings-test-export.md)

`main` 上 CI 的 npm 打包任务失败：#2334 新增的测试通过 project 包引用 `chat-defaults-section`，而该包没有导出这个路径。现在它和项目设置对话框的其他部分一起导出。应用本身没有变化。
