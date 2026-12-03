# 被拒绝与失败的写回尝试写入审计

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

deploy、override 与 rollback 被拒绝或失败时现在也会写入审计行，包含错误码、override 理由、已确认回归与 rollout 阶段。运行的 started/failed 事件携带操作 token。成功的 deploy/rollback 审计行保持原有形状。
