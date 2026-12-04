# Real-process L2 → L3 delivery E2E

- **Date:** 2026-12-03
- **Type:** process
- **Scope:** `rsi-server`, `rsi-adapter`

[中文版](2026-12-03-rsi-real-process-e2e.zh.md)

Added a real-process end-to-end test: it builds both binaries, starts an L3 `rsi-server` and a push-only Codex `rsi-adapter`, checks the fresh server files and `/healthz`, registers a source and ingest/console tokens, writes a hook spool event, and asserts the captured session is delivered and readable through `/console/v1/sessions` with its records and messages-domain visibility.
