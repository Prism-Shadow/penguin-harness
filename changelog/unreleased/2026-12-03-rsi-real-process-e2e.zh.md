# 真实进程 L2 → L3 投递 E2E

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `rsi-server`, `rsi-adapter`

[English](2026-12-03-rsi-real-process-e2e.md)

新增真实进程端到端测试：构建两个二进制，启动 L3 `rsi-server` 与 push-only 的 Codex `rsi-adapter`，检查全新服务端文件与 `/healthz`，注册 source 与 ingest/console token，写入 hook spool 事件，并断言捕获的会话已投递且可通过 `/console/v1/sessions`（含 records 与 messages 域可见性）读取。
