# 启动服务器的程序退出后，服务器会自行结束

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2471](https://github.com/Prism-Shadow/penguin-harness/pull/2471)

[English](2026-12-24-orphaned-server-ends.md)

以前，如果启动 PenguinHarness 服务器并读取其输出的程序意外退出，服务器会不再响应、占满一个处理器核心，并一直占用数据根目录，其他服务器无法在该目录上启动。现在，服务器在下一次写出日志时（例如收到下一个请求时）会保存正在进行的工作、释放数据根目录，并以退出码 1 结束。把输出写入文件的服务器不受影响，例如 `penguin` 命令在后台启动的服务器。
