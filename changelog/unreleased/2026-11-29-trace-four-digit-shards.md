# Four-digit Trace shard filenames

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace-index`, `server`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[中文版](2026-11-29-trace-four-digit-shards.zh.md)

Recognized Trace shard filenames with four or more digits (`<sessionId>_1000.jsonl` and above) across Session resumption, the SQLite Trace index, conversation fork path rewriting, and Agent archive unpack/import.

## Details

- Added `formatTraceFileName`, `parseTraceFileName`, and `parsePositiveTraceIndex` in `packages/core/src/trace/file-name.ts` (and guarded `Writer` rotation at `Number.MAX_SAFE_INTEGER`) to match the canonical zero-padded positive safe integer grammar (`001`..`999`, `1000`, …) while rejecting `_000.jsonl`, `_0001.jsonl`, path/line-separator strings, and out-of-range integers.
- Updated `findLatestTraceFile` and `latestSessionId` in `packages/core/src/trace/resume.ts`, `TraceIndexService` in `library/trace/src/trace-index.ts`, boundary-checked fork path rewriting in `library/trace/src/trace-service.ts`, history wire/cursor/machine-route shard index parsers in `library/trace/` and `library/machine/`, and `unpackAgentZip` / `readPackageTraces` in `library/agent/src/agent-zip.ts` to handle shards past `_999.jsonl`.
