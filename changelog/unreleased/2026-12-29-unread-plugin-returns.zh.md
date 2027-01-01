# 一时读取失败的插件会自行恢复

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-unread-plugin-returns.md)

如果已安装插件的某个文件一时无法读取（例如服务器的文件句柄用尽），该插件或它的图标、文档、工作台会一直缺失，直到插件发生变化或服务器重启。现在，下一次请求会重新读取它。
