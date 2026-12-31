# 在加载应用图之前先绑定监听端口与根目录锁

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `core`, `cli`
- **PR:** [#2239](https://github.com/Prism-Shadow/penguin-harness/pull/2239)

[English](2026-12-17-server-pre-bind-startup-boundary.md)

将服务器的数据根目录加锁、HTTP 监听端口绑定与早期信号处理前置到动态导入应用、插件与 HMR 模块图之前完成。

## 细节

- 在启动应用图前先完成 Node 最低版本校验、`.env` 加载、根目录锁获取、端口绑定及 `SIGINT`/`SIGTERM` 注册；首次导入失败或早期收到退出信号时会关闭监听并释放所有权。
- 新增 `@prismshadow/penguin-core/runtime-env` 子路径，为服务器启动与 CLI 提供共享的端口、Node 版本下限与根目录解析能力。
- 新增构建期启动边界检查，防止绑定前服务器入口静态引入绑定后的运行时或库模块。
