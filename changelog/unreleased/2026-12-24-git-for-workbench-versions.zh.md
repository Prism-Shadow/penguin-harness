# 管理员可以选择由哪个 Git 保存工作台版本

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/setting`, `docs`

[English](2026-12-24-git-for-workbench-versions.md)

**设置 › 服务端 › 高级**新增一行，选择由哪个 Git 保存各 Agent 工作台的历史版本：**自动**、**gitoxide** 或**系统 Git**。名称下方写着正在使用的版本。如果选定的那个在服务端上不可用，这一行会说明，并写出暂时代替它的那个。只有管理员能看到。
