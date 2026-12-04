# 重启恢复关闭被中断的实验运行

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

启动时，上一个进程遗留的 queued/running 运行现在会同时把所属实验与阶段标记为 failed，并追加终态 `run.failed` 事件。SSE 回放到该失败事件即结束，不再让总览与事件流停留在运行中。
