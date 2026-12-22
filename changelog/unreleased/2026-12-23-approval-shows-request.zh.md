# 审批提示完整显示工具调用

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `ui`, `cli`, `docs`

[English](2026-12-23-approval-shows-request.md)

等待审批的工具调用此前只显示一行预览：换行被合并，空白被压缩，长文本被截断，路径被缩短。现在，Web App 的卡片和终端的提示都会在批准之前完整显示每个参数。

## 细节

- 命令和文本保留换行、空白和制表符。在 Web App 中，超过 16 行的内容在框内滚动，框下写明下方还有多少行，并可以完全展开。终端带行号打印全部内容，超出窗口时会注明。
- 看不见的字符和会改变阅读方向的字符显示为标记，并统计数量。终端的单行标签也会标出控制字符和改变方向的字符。
- 服务器会对照 Session 的 Workspace 检查 `read_file`、`write_file`、`edit_file` 的路径和 `exec_command` 的 `workdir`，并跟随链接。`approval_request` 用 `outside` 列出指向外部的路径。
- 模型对调用的说明放在调用下方，并注明出自 Agent。
- MCP 服务器列表和插件安装 MCP 服务器前的提示会给含空白的参数加上引号。该提示不再漏掉非文本参数。
- Agent 的 **API** 标签页中的**试一试**也会标出这些字符。
- `@prismshadow/penguin-core/interfaces` 导出 `readToolRequest`、`visibleLines` 和 `commandLine`；`@prismshadow/penguin-ui` 导出 `ExactText`。
