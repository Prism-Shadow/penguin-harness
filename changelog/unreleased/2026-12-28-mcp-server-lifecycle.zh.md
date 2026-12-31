# 重新连接中途断开的 MCP Server，并完整显示结果

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `packages/core`, `packages/docs`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570), [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[English](2026-12-28-mcp-server-lifecycle.md)

MCP Server 退出或不再认得会话后，会在下一次调用它的工具时或下一个模型上下文重新连接。此前它的工具会一直失败，直到 Session 关闭。断开时正在执行的调用不会重新发送。

## 细节

- 修改条目的 `permission`、超时、输出上限或描述不再重启 Server。
- 工具结果和 Server 的工具定义里的 Vault 值会换回对应的引用。此前只处理错误信息。不足 6 个字符的值保持原样。除错误信息外，纯小写单词、较短的数字，以及工具 schema 里的 `enum` 和 `const` 值也保持原样。
- 只支持 2026-07-28 版协议的 Server 可以连接。
- 结果不符合工具的输出 schema 时照常显示。此前这样的结果会丢失。
- 回答在给出结果之前就结束时，调用立即失败。
- 工具列表有变时，下一个模型上下文采用新列表。
- 工具在调用过程中要求输入时，调用失败并说明原因。
- Server 返回 401 时报告为等待登录；条目自带 `Authorization` 请求头的除外。
