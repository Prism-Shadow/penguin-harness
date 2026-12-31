# 预装 AgentCanvas

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `packages/server`, `packages/cli`, `packages/desktop`, `packages/landing`, `library/plugin`
- **PR:** [#2611](https://github.com/Prism-Shadow/penguin-harness/pull/2611)

[English](2026-12-30-agent-canvas-preinstalled.md)

- **带图表、步骤、表单和小计算器的回复**来自插件 [`@penguinharness/agent-canvas`](https://github.com/Prism-Shadow/agent-canvas) 0.1.0，随 PenguinHarness 附带。新建的 `default_agent` 自带它。Web App 绘制界面，命令行与消息渠道显示为文字。
- **已有的 Agent 只在点击后改变**，入口是输入框上方的提示（[插件提议](2026-12-30-plugin-offers.zh.md)）。
- 插件列入插件市场的精选。
- 从源码仓库启动的服务端同样加载外部预装插件。
