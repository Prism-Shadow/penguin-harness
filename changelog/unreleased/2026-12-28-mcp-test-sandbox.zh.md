# 在沙盒中测试 MCP Server

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/agent`, `packages/server`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570), [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[English](2026-12-28-mcp-test-sandbox.md)

在 Agent 的 MCP 设置里测试连接时，本地 Server 现在按当前沙盒设置启动，与新建的 Session 一致。此前测试时不受沙盒限制。没有沙盒后端能实施这些设置时，测试会报告原因，不会启动 Server。
