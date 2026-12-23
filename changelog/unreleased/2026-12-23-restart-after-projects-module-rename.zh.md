# 修复热更新重命名 `ProjectsModule` 后 Server 无法重启的问题

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2406](https://github.com/Prism-Shadow/penguin-harness/pull/2406)

[English](2026-12-23-restart-after-projects-module-rename.md)

修复了一个只在重启时出现的故障。热更新将 `ProjectsModule` 改名后，Server 仍能正常处理请求，但下次启动时会按旧模块名查找 `Access`，导致启动失败。
