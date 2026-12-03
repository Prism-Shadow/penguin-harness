# serve CLI 冒烟测试

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `rsi-server`

[English](2026-12-03-rsi-bin-smoke.md)

新增 serve CLI 冒烟测试：在临时端口启动 `penguin-rsi-server serve`，检查 `rsi.db`、`blobs/`、`admin-token`、`server.lock` 已创建，请求 `/healthz`，并断言 SIGTERM 后锁被释放。空目录 `serve` 现在会预先创建 `blobs/` 目录。
