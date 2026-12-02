# Configurable compaction pipeline

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `cli`, `web`, `docs`
- **PR:** [#2029](https://github.com/Prism-Shadow/penguin-harness/pull/2029)
- **Issue:** [#2017](https://github.com/Prism-Shadow/penguin-harness/issues/2017)

[中文版](2026-12-02-configurable-compaction-pipeline.zh.md)

Context compaction gained a configurable multi-stage pipeline (`compaction.steps`), cold-cache idle observation masking (`compaction.pre_turn.mask_observations`), post-turn budget triggers (`compaction.post_turn_ratio`), a consecutive-failure circuit breaker (`compaction.max_consecutive_failures`), and focused manual compaction (`/compact [focus]`), implementing the design in [#2018](https://github.com/Prism-Shadow/penguin-harness/pull/2018) while compiling existing flat `compaction` settings unchanged.

## Pipeline configuration and validation

- Added `compileCompactionPipeline` and `validateCompactionConfig` in `@prismshadow/penguin-core` to validate monotonic 4-stage ordering (`keep_tail` / `mask_observations` before `summarize`, `restore_state`, and `handoff_fallback`), enforce `handoff_fallback.mode: "discard"` as a sole step, and reject contradictory `mode` + `steps` pairs.
- Updated Agent configuration saving and partial `PUT` reconciliation in `@prismshadow/penguin-library-agent` to preserve `steps` and `pre_turn` across flat settings edits, support explicit `null` field removals, strip redundant pre-seeded `mode` keys when `steps` is saved, return HTTP `400` on invalid pipeline definitions, and keep the last valid compiled pipeline on live reload when a manual disk edit fails validation.

## Primitives and cold-cache masking

- Implemented `mask_observations` with source-qualified slot tracking (`local:<k>:*` and `<shard>:<k>:*`), image stripping, content-verified `dedupe_file_reads` within uninterrupted read epochs, and `pre_turn.mask_observations` gated by `idle_minutes >= 5` and `min_savings_tokens` with durable `request_begin` writes before `setHistory`.
- Implemented `keep_tail` over tool-closed canonical turns with zero-copy cross-shard `Retained context slice:` trailers (up to four predecessor shards), role-alternation assembly, and cross-model wire projection.
- Extended `summarize` with optional isolated auxiliary models (`summarize.model: { provider, model_id }`) billed to the auxiliary model in `UsageRecorder` and `TraceService`, outer `[analysis]` / `<analysis>` stripping (`strip_analysis`), ephemeral isolated `overflow_trim_head` retries, and manual `/compact [focus]` up to 4,000 characters.
- Implemented `restore_state` (`recent_user_messages_tokens`, `recent_files`, `scratchpad_files`, and `running_background_tasks`) under descriptor-verified `ToolFs` confinement honoring `denyAll`, `readDisabled`, `maskPaths`, symlink and FIFO checks, and case-insensitive / `(dev, ino)` exclusions for `.project_config.toml` and `.vault.toml`.
- Added `handoff_fallback` with non-warning openings for zero-LLM pipelines, bijectively escaped `[Carried user request]` blocks (redacted against the Agent vault during archive export), iterative first-request headroom trimming, and the `max_consecutive_failures` circuit breaker.

## Recovery, traces, CLI and Web

- Updated `Writer`, `resumeTrace`, `.closure.json` / `.compaction-state` sidecar checkpoints, `buildContextBreakdown`, `forkSessionTrace`, and `importTraceFile` to replay cross-shard retained slices deterministically, rewrite shard pointers on fork without mutating restored workspace file sections, and strip dangling predecessor masks on single-file import.
- Added `Session.compact({ focus })`, `POST /api/sessions/:sessionId/compact` request-body `focus`, CLI `/compact [focus]`, Web `/compact [focus]` autocomplete and non-warning compaction banner rendering, and bilingual documentation in `packages/docs/content/`.
