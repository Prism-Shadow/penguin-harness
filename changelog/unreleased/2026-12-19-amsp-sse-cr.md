# Timely delivery of CR-terminated SSE events

- **Date:** 2026-12-19
- **Type:** fix
- **Scope:** `amsp`
- **PR:** [#2321](https://github.com/Prism-Shadow/penguin-harness/pull/2321)

[中文版](2026-12-19-amsp-sse-cr.zh.md)

`readSse` stopped waiting for another chunk when a carriage return (CR) closed the blank line after an event. Previously, a connection failure during that wait could cost the reader a complete event, including `[DONE]`.

## Split line endings

The reader counted a following line feed as part of the same CRLF pair, even when an empty chunk separated the two bytes.
