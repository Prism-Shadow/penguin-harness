# 启动服务器的程序退出后，服务器会自行结束

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2471](https://github.com/Prism-Shadow/penguin-harness/pull/2471)

[English](2026-12-24-orphaned-server-ends.md)

以前，如果启动 PenguinHarness 服务器并读取其输出的程序意外退出，服务器会不再响应、占满一个处理器核心，并一直占用数据根目录，其他服务器无法在该目录上启动。现在服务器会像正常退出一样关闭：停止并保存正在进行的工作，然后释放数据根目录。

## 细节

- 服务器在下一次写出日志时发现这一情况，例如收到下一个请求时。退出码为 1，因此设置了失败后重启的服务管理器会重新启动它。
- 把输出写入文件的服务器不受影响，`penguin` 命令在后台启动的服务器和其他机器上的服务器都是这样。
