# 失联的 Workspace 不再拖垮整个服务器

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2392](https://github.com/Prism-Shadow/penguin-harness/pull/2392)

[English](2026-12-22-command-directory-check.md)

Session 的目录所在磁盘不再响应时（例如失联的网络挂载点），`exec_command` 只会拖住这个 Session。此前一条这样的命令就会让服务器对所有人停止响应，直到重启。

## 细节

- `exec_command` 检查启动目录时不再阻塞服务器。检查的内容和报错信息不变。
- 一轮中的命令仍按模型给出的顺序启动，因此排在等待目录的命令之后的命令也会等待。
- 命令在等待目录响应期间被中断时，不会再启动。
- 这个 Session 本身仍会一直等到磁盘恢复。所有 Session 合计有四个调用卡在这样的磁盘上时，每个 Session 的命令也都会等待，与服务器的其他文件操作一样。
