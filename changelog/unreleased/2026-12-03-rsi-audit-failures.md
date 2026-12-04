# Denied and failed writeback attempts are audited

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-audit-failures.zh.md)

Deploy, override, and rollback attempts now leave an audit row when they are denied or fail, including the error code, override reason, acknowledged regressions, and rollout stage. Run started and failed events carry the acting token. Successful deploy and rollback rows keep their existing shape.
