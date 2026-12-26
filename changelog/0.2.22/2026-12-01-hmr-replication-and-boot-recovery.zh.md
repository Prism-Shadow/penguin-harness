# HMR 原子复制、Socket ABI 校验与启动读取恢复

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `library/machine`, `server`, `web`
- **PR:** [#1995](https://github.com/Prism-Shadow/penguin-harness/pull/1995)

[English](2026-12-01-hmr-replication-and-boot-recovery.md)

远程 HMR 推送改为只打包当前构建引用的 store 产物（排除运行期 `.unpacked/` 缓存），将同一份清单字节写入按次命名的暂存文件并在 `tar` 成功后原子替换 `harness.json`，并在 Reinstall 时始终重新同步远端 store。

## 细节

- 在传输 HMR 归档前拦截缺失或非法的 `platform.bundle`、`cli.bundle`、`web.manifest` 与 `assets.dir` 指针。
- 在 API WebSocket attach 时校验 `apiSocketRef.sessionIsLive`，对不兼容宿主以关闭码 `4026` 拒绝，使客户端展示宿主升级提示并停止重连，避免误报 `session_revoked` 或陷入 `1011` 循环。
- 为断开的本地 API Socket 增加幂等 GET 的 HTTP 回退，并为项目与 Agent 启动列表加入有界重试（遇认证、宿主升级或身份变更立即停止）。
