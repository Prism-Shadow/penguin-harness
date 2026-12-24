# 文档列出了所有内置插件

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `docs`, `plugins`, `ci`

[English](2026-12-24-plugin-lists-complete.md)

Skill 页面的内置插件表补上了电脑操作、备份、任务管理器、Electron 测试和 Agent State Git 命令行。Electron 测试现在显示发行版本，不再是 0.1.0。

CI 会运行 `node scripts/check-plugin-lists.mjs`：随产品提供的插件在表里没有对应的行、两种语言的行不一致，或者插件版本落后于仓库版本时，检查不通过。
