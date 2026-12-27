# Retrying a numbered send kept a single task in the queue

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `server`, `library/plugin`
- **PR:** [#2556](https://github.com/Prism-Shadow/penguin-harness/pull/2556)

[中文版](2026-12-27-task-request-receipts.zh.md)

A connection could drop after the server queued a message but before the browser saw the response. When the browser repeated the request, it queued the same message twice. The server began accepting an optional `clientRequestId` on task submissions so that a retry could retrieve the original result.

## Details

- Concurrent copies of a numbered send shared the same result. Retrying after an upload was consumed or a follow-up was recalled also returned the original receipt.
- The server kept each receipt for two minutes in the process that accepted the task. Using a new ID or omitting it allowed a separate send.
