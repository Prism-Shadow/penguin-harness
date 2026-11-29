# 支持四位及以上编号的 Trace 分片文件名

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace-index`, `server`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[English](2026-11-29-trace-four-digit-shards.md)

在会话恢复、SQLite Trace 索引、会话分叉路径重写以及 Agent 压缩包导入解包中，支持识别四位及以上编号的 Trace 分片文件名（`<sessionId>_1000.jsonl` 及以上）。

## 细节

- 在 `packages/core/src/trace/file-name.ts` 中新增 `formatTraceFileName` 与 `parseTraceFileName`，统一匹配 `Writer` 生成的规范前导零正安全整数分片名（`001`..`999`、`1000` 等），并拒绝非规范的 `_000.jsonl`、`_0001.jsonl`、带路径分隔符的字符串及越界整数。
- 更新 `packages/core/src/trace/resume.ts` 的 `findLatestTraceFile` 与 `latestSessionId`（按解析后的 `sessionId` 与数值分片序号排序）、`library/trace/src/trace-index.ts` 的 `TraceIndexService`、`library/trace/src/trace-service.ts` 的分叉路径重写，以及 `library/agent/src/agent-zip.ts` 的 `unpackAgentZip` / `readPackageTraces`，使其正确处理超过 `_999.jsonl` 的分片。
