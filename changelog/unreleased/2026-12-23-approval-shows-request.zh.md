# 审批提示完整显示工具调用

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2435](https://github.com/Prism-Shadow/penguin-harness/pull/2435)

[English](2026-12-23-approval-shows-request.md)

Web App 的卡片和终端的提示会在批准之前完整显示所询问的工具调用，每个参数都保留换行和空白。此前只显示一行预览。

## 细节

- 命令和文本保留换行、空白和制表符。在 Web App 中，超过 16 行（卡片中有多个框时为 8 行）的内容在框内滚动，框下写明下方还有多少行，并可以完全展开。终端打印全部内容，一行放不下的文本带行号；调用超出窗口时会注明。使用 `--json` 时，这些内容和提问一起写到 stderr，stdout 只有结果。
- `penguin run` 和 `penguin session input` 在看得到的地方提问。输出写入文件或经过 `tee` 时，调用和提问显示在 stderr 或终端本身。如果没有终端可以显示提问，这次调用会被拒绝。`penguin chat` 的输出被重定向时，直接回车不算回答。
- 在终端中，接续上一行的行以 `|` 开头，与提示本身的行区分开。
- 模型或工具写出的内容在送到终端之前会去掉转义序列和其他控制字符，颜色保留。
- 看不见的字符和会改变阅读方向的字符显示为标记，并统计数量。终端的单行标签也会标出控制字符和改变方向的字符。
- 一次调用重复给出同一个参数时，工具得到的是最后一个值。提示和单行标签显示的就是它，提示还会指出参数重复。
- 服务器会对照 Session 的 Workspace 检查 `read_file`、`write_file`、`edit_file` 的路径和 `exec_command` 的 `workdir`，并跟随链接。`approval_request` 用 `outside` 列出指向外部的路径。命令本身会改动什么不在检查之列。
- 在 Web App 中，提问要在同一位置停留 0.7 秒，点击、触摸或按键才算作答。按得过早不会作答，卡片会显示一圈轮廓并获得焦点。如果卡片的开头刚好在视野上方，第一次按下会先把它带进视野。
- 允许调用时会再检查一次路径。如果其中某个路径此后变为指向外部，调用不会执行，而是再次询问。
- 检查路径不会卡住服务器。磁盘一秒内没有响应时，路径会显示为未能检查。在 Windows 上，网络共享和设备路径会直接注明在外部，不会被打开。
- `GET …/approvals` 同样带有 `outside`，**试一试**会显示它。
- 在 Web App 中，这些提醒显示在按钮旁边。较高的卡片开头不在视野内时，按钮旁边的**开头在上方**可以把它带回视野。窄屏下，**快捷方式**按钮会给等待审批的卡片让出位置。
- 模型对调用的说明放在调用下方，并注明出自 Agent。卡片上方的那一行仍以它为标签。
- MCP 服务器列表和插件安装 MCP 服务器前的提示会给含空白的参数加上引号。该提示不再漏掉非文本参数。
- Agent 的 **API** 标签页中的**试一试**也会标出这些字符。
- `@prismshadow/penguin-core/interfaces` 导出 `readToolRequest`、`visibleLines` 和 `commandLine`；`@prismshadow/penguin-ui` 导出 `ExactText`。
