# 递归删除可能越界时先请求审批

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `core`, `library/platform`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-30-command-guard.md)

PenguinHarness 为所有 Agent 预装了命令预检插件，子 Agent 同样适用。递归删除可能清空工作区、越出工作区，或涉及 `"$dir"/*` 这类目标不明确的路径时，插件会请求人工审批。即使会话允许完全访问，检查也会生效，无需安装沙盒。

已有 Project 的预装方式见[向后兼容](2026-12-30-backward-compatibility.zh.md)。
