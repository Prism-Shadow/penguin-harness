# 命令结束即返回结果，每次工具调用都会结束

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2373](https://github.com/Prism-Shadow/penguin-harness/pull/2373)

[English](2026-12-22-command-end-and-call-bounds.md)

命令及其输出一结束，结果就会返回。此前每条命令结束后都要再等 50 ms（Windows 上为 500 ms），等待已经不可能再出现的输出。

## 细节

- `exec_command` 和 `input_command` 只有在后台子进程仍占住输出管道时，才会在命令退出后继续等待，时长上限与此前相同。服务器负载较高时，在这段等待末尾到达的输出不再丢失。
- 命令没有留下任何进程时，跳过随后的强制终止。
- `edit_file` 以 `replace_all` 替换数千处时，只扫描一遍文件即可生成 diff。替换 10,000 处此前需要 19 秒，期间服务器无法响应任何请求，现在只需 14 ms。
- 工具在中断或超时后 5 秒内仍未返回时，不再等待它，调用以已产出的内容收尾。此前这样的工具会一直拖住整轮，中断也无法生效。
- 调用正在等待 MCP Server 连接、而连接被取消时，以失败的调用收尾，不再中途断开而没有输出。
- 调用方提前离开 `executeTool` 的流时，工具随之停止。
- `executeTool` 拆分到 `environment/execution/`：输出窗口、运行中的调用及其上限、调用的结局。输出逐字节不变。
