# Cache-write and prompt-length tiered model pricing

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `model-catalog`, `server`, `web`, `docs`
- **PR:** [#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028)
- **Issue:** [#1960](https://github.com/Prism-Shadow/penguin-harness/issues/1960)

[中文版](2026-12-02-tiered-cache-pricing.zh.md)

Separated uncached prompt input from cache-creation writes across token accounting and model pricing, added whole-request prompt-length rate tiers, and corrected the cache hit-rate denominator to include uncached input tokens (implementing PRFC-0041 from [#1981](https://github.com/Prism-Shadow/penguin-harness/pull/1981)). Read-time handling of older config files, database rows, and Trace archives is recorded in [backward compatibility](2026-12-02-backward-compatibility.md).

## Details

- Added `input` alongside `cache_read`, `cache_write`, and `output` on AMSP `/v1` `TokenCounts`, `usage_records` (migration `2026-12-02-usage-records-input`), Trace round and file summaries, Cost Center queries, Task Manager session trees, and the four-segment Token charts (`--ui-chart-input` across all four built-in themes).
- Extended `[models.pricing]` with `input`, optional `cache_write` (inheriting `input` within the matched tier when omitted), and strictly ascending `[[models.pricing.tiers]]` (`above_prompt_tokens`), plus `--price-input` on `penguin config model add`.
- Evaluated prompt-length tiers per individual LLM request attempt (`promptTokens > above_prompt_tokens`) before summing USD across retries, multi-attempt turns, compactions, subagents, sessions, and daily buckets.
- Computed cache hit rate as `cache_read / ((input ?? 0) + cache_read + cache_write)` across Web, Trace, and Cost Center views, returning no rate only when total prompt tokens equal zero.
- Updated built-in catalog entries with explicit 5-minute `cache_write` rates where vendors charge a write premium and prompt-length `tiers` on long-context presets (`openai`, `anthropic`, `google`, `qwen-pay-as-you-go`, `minimax`, `openrouter`, `opencode-go`, `penguin-go`), and added progressive disclosure for optional **Cache write price** and **Add long-context tier** controls in Model Settings.
