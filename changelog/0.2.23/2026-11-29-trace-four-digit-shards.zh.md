# 读取第 999 个之后的 Trace 分片

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace`, `agent`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[English](2026-11-29-trace-four-digit-shards.md)

Session 轮转超过第 999 个 Trace 文件后写出 `<sessionId>_1000.jsonl`，现在所有读取方都能找到它：恢复 Session、对话页与 Trace 页背后的 Trace 索引、分叉时改写摘要中的 Trace 路径，以及 Agent zip 导入。

## 细节

- `packages/core/src/trace/file-name.ts` 统一 Writer 与读取方使用的分片文件名：`formatTraceFileName` 与 `parseTraceFileName`（`001` … `999`、`1000`…；Writer 不会产生的写法，例如 `_0001.jsonl`，不算分片）。
- `findLatestTraceFile` 与 `latestSessionId`（core）、`TraceIndexService` 与分叉的摘要改写（`library/trace`）、`unpackAgentZip` / `readPackageTraces`（`library/agent`）都用它解析分片；拼接分片路径的位置都用它生成文件名。
