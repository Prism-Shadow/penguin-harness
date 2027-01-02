# 数据根目录已被占用时避免重复启动服务

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `server`
- **PR:** [#2366](https://github.com/Prism-Shadow/penguin-harness/pull/2366)

[English](2026-12-22-server-launch-check.md)

修复了已有服务占用数据根目录但命令行无法连接时，`penguin server` 和 `penguin web` 仍会启动子进程的问题。两条命令都会提示目录已被占用，并以退出码 1 退出。
