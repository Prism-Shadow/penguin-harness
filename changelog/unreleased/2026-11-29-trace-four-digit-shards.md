# Four-digit Trace shard filenames

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace-index`, `server`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[中文版](2026-11-29-trace-four-digit-shards.zh.md)

Recognized Trace shard filenames with four or more digits (`<sessionId>_1000.jsonl` and above) across Session resumption, the SQLite Trace index, conversation fork path rewriting, and Agent archive unpack/import.

## Details

- Added `formatTraceFileName` and `parseTraceFileName` in `packages/core/src/trace/file-name.ts` to match the canonical zero-padded positive safe integer grammar (`001`..`999`, `1000`, …) produced by `Writer` while rejecting non-canonical `_000.jsonl`, `_0001.jsonl`, path-prefixed strings, and out-of-range integers.
- Updated `findLatestTraceFile` and `latestSessionId` in `packages/core/src/trace/resume.ts` (sorting parsed candidates by `sessionId` and numeric shard index), `TraceIndexService` in `library/trace/src/trace-index.ts`, fork path rewriting in `library/trace/src/trace-service.ts`, and `unpackAgentZip` / `readPackageTraces` in `library/agent/src/agent-zip.ts` to handle shards past `_999.jsonl`.
