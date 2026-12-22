# 缺少沙盒时，Agent 会在无人值守评测或清理前建议安装

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/sandbox`, `library/platform`, `docs`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-22-sandbox-setup-advice.md)

本机没有可用的沙盒后端时，服务端会要求 Agent 在无人值守评测或递归清理前提醒用户。子 Agent 把提醒交给调用方转达。沙盒拒绝执行命令时，错误信息会告诉 Agent 该等检查结束、建议安装后端，还是请管理员排查自检失败或后端能力不足的问题。提醒不会改变当前会话的权限。
