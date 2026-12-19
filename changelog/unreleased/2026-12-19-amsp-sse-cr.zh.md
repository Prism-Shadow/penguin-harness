# 以 CR 换行的 SSE 事件不再延迟

- **Date:** 2026-12-19
- **Type:** fix
- **Scope:** `amsp`
- **PR:** [#2321](https://github.com/Prism-Shadow/penguin-harness/pull/2321)

[English](2026-12-19-amsp-sse-cr.md)

当事件后的空行以回车符（CR）结束时，`readSse` 会立即交付事件，无需等待下一个数据块。此前，如果连接在等待期间断开，读取器就可能丢失已经收全的事件，包括 `[DONE]`。

## 跨数据块的换行符

即使回车符和随后的换行符之间隔着空数据块，读取器也会把这对 CRLF 作为一次换行处理。
