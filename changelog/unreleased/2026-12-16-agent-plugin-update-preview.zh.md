# 按 Agent 预览插件更新

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/plugin`, `library/agent`
- **PR:** [#2286](https://github.com/Prism-Shadow/penguin-harness/pull/2286)

[English](2026-12-16-agent-plugin-update-preview.md)

在插件市场和 Agent 设置中，更新确认框会先显示插件名和备份提示，再列出即将覆盖的副本。市场的更新按钮会显示有多少个 Agent 的副本需要更新。

## 细节

- 确认框按 Agent 分组，区分技能和工作台，列出二者及钩子的已装版本和目标版本，并标明要替换的 MCP 服务器。
- 预览中的长名称和版本号可以换行显示。
- 更新期间，按 Esc 或点击弹窗外部都不会关闭确认框。
