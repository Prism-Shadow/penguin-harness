# Derive automatic compaction thresholds per model

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `docs`, `ui-gallery`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[中文版](2026-12-02-model-compaction-threshold.zh.md)

Derived each Session's automatic context-size compaction threshold from the active model's context window instead of seeding a fixed `256000` threshold on every new Agent.

## Details

- Stopped writing `compaction.max_context_length: 256000` into `system_config.yaml` when initializing or resetting an Agent, and updated **Update kernel** to remove untouched `256000` and `128000` values on unedited Runtime tabs while keeping edited Runtime tabs unchanged.
- Added `resolveCompactionThreshold` in `packages/core`: when `compaction.max_context_length` is omitted, the threshold is `min(256000, W - reserve(W))` for the running model's window `W`, re-read from `.project_config.toml` at each compaction checkpoint; a positive value is a manual threshold capped at `W - reserve(W)`, and `<= 0` disables context-size compaction.
- Took the compaction check's request total from the last completed ordinary request only, so a failed attempt or a compaction request no longer moves it, including after a resume.
- Supported `compaction.maxContextLength: null` on `PUT /api/projects/:projectId/agents/:agentId/config` to delete `max_context_length` and return an Agent to automatic derivation, and added `compactionThresholdMode` (`"automatic"`, `"manual"`, `"disabled"`, or `null`) to `GET /api/sessions/:sessionId/context`.
- Updated the Web composer's context ring, composition panel, threshold dialog, small-window notice, Agent Runtime settings tab, UI Gallery mocks, and bilingual documentation for automatic and manual compaction thresholds.
