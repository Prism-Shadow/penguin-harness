# Adapter 守护进程消费 hook 事件并投递修订

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-adapter`

[English](2026-12-03-rsi-adapter-capture-loop.md)

Adapter 守护进程现在运行 capture→delivery 循环：hook spool 事件按会话唤醒一次增量 capture，消费后标记 spool 行，配置了 `RSI_SERVER_URL` 与 `RSI_INGEST_TOKEN` 时把队列中的修订投递到 L3。capture 失败时 spool 事件保留到下一轮；投递重试沿用既有的退避与暂停语义。
