# 内置 Git 引擎缺少文件时，工作台版本照样有记录

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `plugins/agent-state-gitcl`, `docs`

[English](2026-12-23-git-engine-stands-in.md)

如果安装包里没有对应平台的 `agent-state-gix` 原生文件，之前就没有任何引擎能记录工作台的版本，工作台既存不了也恢复不了。现在使用电脑自带 `git` 的 `agent-state-gitcl` 会一起列入，在这种情况下自动接替。gitoxide 可用时仍然用它。

在没有安装 Apple 命令行工具的 Mac 上，查找 `git` 不会再弹出安装窗口。
