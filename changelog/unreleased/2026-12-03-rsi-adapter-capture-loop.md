# Adapter daemon captures spool events and delivers revisions

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-adapter`

[中文版](2026-12-03-rsi-adapter-capture-loop.zh.md)

The adapter daemon now runs a capture→delivery loop: hook spool events wake one incremental capture per session, consumed events are marked in the spool table, and queued revisions are delivered to L3 when `RSI_SERVER_URL` and `RSI_INGEST_TOKEN` are configured. A failed capture leaves its spool event pending for the next tick; delivery retries use the existing backoff and pause semantics.
