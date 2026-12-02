# Derive automatic compaction thresholds per model

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `docs`, `ui-gallery`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[中文版](2026-12-02-model-compaction-threshold.zh.md)

Derived each Session's automatic context-size compaction threshold from the active model's context window and context-length pricing tiers instead of seeding a fixed `256000` threshold on every new Agent.

## Details

- Stopped writing `compaction.max_context_length: 256000` into `system_config.yaml` when initializing or resetting an Agent, and updated **Update kernel** to remove untouched `256000` and `128000` values on unedited Runtime tabs while keeping edited Runtime tabs unchanged.
- Added `resolveCompactionThreshold`, `classifyCompactionPricing`, and `firstContextSurchargeBoundary` in `packages/core`: when `compaction.max_context_length` is omitted, thresholds derive from the lower of the model's context window and its first usable prompt-token surcharge tier minus the compaction reserve, while preserving the `256000` cap on existing three-bucket model pricing entries until their pricing is upgraded.
- Supported `compaction.maxContextLength: null` on `PUT /api/projects/:projectId/agents/:agentId/config` to delete `max_context_length` and return an Agent to automatic derivation, and added `compactionThresholdMode` (`"automatic"`, `"manual"`, `"disabled"`, or `null`) to `GET /api/sessions/:sessionId/context`.
- Updated the Web composer's context ring, composition panel, threshold dialog, small-window notice, Agent Runtime settings tab, UI Gallery mocks, and bilingual documentation for automatic and manual compaction thresholds.
