# 一时读不出来的插件或 Skill 会自动恢复

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`

[English](2026-12-23-unread-package-comes-back.md)

以前，已安装的插件只要有一次读取失败，例如服务器的文件句柄暂时不够，就会一直从插件库里消失，直到文件变化或服务器重启。现在下一次请求时会重新读取。Agent 的 Skill、hook 包及其图标也是如此。
