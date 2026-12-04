# HMR 原子复制、Socket ABI 校验与启动读取恢复

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `library/machine`, `server`, `web`
- **PR:** [#1995](https://github.com/Prism-Shadow/penguin-harness/pull/1995)

[English](2026-12-01-hmr-replication-and-boot-recovery.md)

远程 HMR 推送改为只打包当前构建引用的 store 产物，先将 `harness.json` 解包为 `harness.json.next` 并在 `tar` 成功后原子替换，并在 Reinstall 时始终重新同步远端 store。

## 细节

- 在传输 HMR 归档前拦截缺失或非法的 `platform.bundle`、`cli.bundle`、`web.manifest` 与 `assets.dir` 指针。
- 在 HMR 宿主激活阶段校验 `apiSocketRef.sessionIsLive`，避免不兼容宿主陷入 WebSocket `1011` 死循环。
- 为断开的本地 API Socket 增加幂等 GET 的 HTTP 回退，并为项目与 Agent 启动列表加入有界重试（遇认证或身份变更立即停止）。
