# 支持四位及以上编号的 Trace 分片文件名

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace-index`, `server`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[English](2026-11-29-trace-four-digit-shards.md)

在会话恢复、SQLite Trace 索引、会话分叉路径重写以及 Agent 压缩包导入解包中，支持识别四位及以上编号的 Trace 分片文件名（`<sessionId>_1000.jsonl` 及以上）。

## 细节

- 在 `packages/core/src/trace/file-name.ts` 中新增 `formatTraceFileName`、`parseTraceFileName` 与 `parsePositiveTraceIndex`（并在 `Writer` 中对 `Number.MAX_SAFE_INTEGER` 轮转上限加保护），统一匹配规范前导零正安全整数分片名（`001`..`999`、`1000` 等），拒绝 `_000.jsonl`、`_0001.jsonl`、含路径或换行分隔符的字符串及越界整数。
- 更新 `packages/core/src/trace/resume.ts` 的 `findLatestTraceFile` 与 `latestSessionId`、`library/trace/src/trace-index.ts` 的 `TraceIndexService`、`library/trace/src/trace-service.ts` 带边界校验的分叉路径重写、`library/trace/` 与 `library/machine/` 的历史流与机器路由分片序号解析，以及 `library/agent/src/agent-zip.ts` 的 `unpackAgentZip` / `readPackageTraces`，使其正确处理超过 `_999.jsonl` 的分片。
