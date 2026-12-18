# 工作台开发指南补充了多会话并行说明

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `skills`
- **PR:** [#2316](https://github.com/Prism-Shadow/penguin-harness/pull/2316)

[English](2026-12-18-parallel-workbench-chat.md)

`penguin-plugin` Skill 要求 AI 助手在桌面端常驻显示左侧会话列表，提供**新建对话**入口，标明当前会话及运行、未读和错误状态。窄屏下可使用左侧抽屉。

指南说明了如何让用户在等待回复时继续使用其他会话，并补充了检查步骤，覆盖回复顺序与发送顺序不同、后台请求失败和两个会话同时运行时刷新页面的情况。
