# 指出 Project 权限设置里拼错的键

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `core`, `project`, `web`, `docs`
- **PR:** [#2586](https://github.com/Prism-Shadow/penguin-harness/pull/2586)

[English](2026-12-22-unknown-permission-keys.md)

Project 配置文件里拼错的键（例如 `aproval_mode`）原来不起作用，也没有任何提示。现在 Project 设置的「默认值」与「安全策略」标签页会列出这样的键，服务器日志也会记一次文件与键名。

## 细节

- 范围是 `[default_chat]` 与 `[command_policy]` 里的键。
- 这样的键仍然不起作用，因为更新的版本可能认识它。保存标签页会去掉它，与以前一样。
- API：`GET /api/projects/:projectId/chat-defaults` 与 `GET /api/projects/:projectId/command-policy` 新增 `unknownKeys`。
