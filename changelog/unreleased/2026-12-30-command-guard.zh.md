# 递归删除可能越界时先请求审批

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `core`, `library/platform`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-30-command-guard.md)

PenguinHarness 预装了「项目安全策略」插件，也支持从插件市场安装。新项目默认打开安全策略，只启用递归删除预检。主 Agent 和子 Agent 执行可能越界的递归删除命令前都需人工确认，无需安装沙盒。

已有 Project 的升级方式见[向后兼容](2026-12-30-backward-compatibility.zh.md)。
