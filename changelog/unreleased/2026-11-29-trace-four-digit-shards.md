# Trace shards past 999 are read

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`, `trace`, `agent`, `docs`
- **PR:** [#1965](https://github.com/Prism-Shadow/penguin-harness/pull/1965)
- **Issue:** [#1964](https://github.com/Prism-Shadow/penguin-harness/issues/1964)

[中文版](2026-11-29-trace-four-digit-shards.zh.md)

A Session that rotates past its 999th Trace file writes `<sessionId>_1000.jsonl`, and every reader now finds it: resuming the Session, the Trace index behind the conversation and Trace pages, a fork's rewrite of the Trace path in a summary, and Agent zip import.

## Details

- `packages/core/src/trace/file-name.ts` holds the shard filename for the Writer and the readers: `formatTraceFileName` and `parseTraceFileName` (`001` … `999`, `1000`, …; a spelling the Writer never produces, such as `_0001.jsonl`, is not a shard).
- `findLatestTraceFile` and `latestSessionId` (core), `TraceIndexService` and the fork's summary rewrite (`library/trace`), and `unpackAgentZip` / `readPackageTraces` (`library/agent`) parse shards with it; the places that build a shard path format it with it.
