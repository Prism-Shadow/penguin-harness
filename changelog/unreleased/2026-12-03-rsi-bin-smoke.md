# Serve CLI smoke test

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-bin-smoke.zh.md)

Added a serve CLI smoke test that starts `penguin-rsi-server serve` on an ephemeral port, checks that `rsi.db`, `blobs/`, `admin-token`, and `server.lock` are created, requests `/healthz`, and asserts SIGTERM releases the lock. An empty `serve` now creates the `blobs/` directory eagerly.
