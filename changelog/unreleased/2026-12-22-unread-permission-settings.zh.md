# 拼错的权限设置按更严格的一侧处理

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `project`, `web`, `docs`
- **PR:** [#2334](https://github.com/Prism-Shadow/penguin-harness/pull/2334)

[English](2026-12-22-unread-permission-settings.md)

Project 配置文件里拼错的 `approval_mode` 过去当作“未设置”，新 Session 因此以 `allow-all` 开始。现在它按 `always-ask` 处理。Project 设置的默认值标签页会引用文件里的原文，服务器日志记一次文件与该值。命令策略遵循同样的规则：既不是 `true` 也不是 `false` 的开关会打开策略，而不是关闭它。

## 细节

- 凡不是四种模式之一的 `approval_mode` 都算在内，空值也是；不是表的 `default_chat` 同样如此。没有这个键仍表示未设置。
- 不是表的 `command_policy` 按启用处理，使用出厂规则。不是列表的 `rules` 同样按出厂规则处理。
- 没有名称的命令策略规则照常生效，以它在列表中的位置命名（`rule 2`）。没有正则表达式的规则仍不拦截任何命令；安全策略标签页与日志现在会指出它。
- 文件里有这样的值时，两个标签页的保存按钮都可用，写入的就是标签页上显示的内容。
- API：`GET /api/projects/:projectId/chat-defaults` 新增 `approvalModeUnread`，`GET /api/projects/:projectId/command-policy` 新增 `unread`。
- Core：`readCommandPolicy` 取代导出的 `parseCommandPolicy`，并新增 `readChatApprovalMode`。
