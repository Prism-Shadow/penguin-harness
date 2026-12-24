# Qwen3.8 SFT recipe research plan

- **Date:** 2026-12-13
- **Type:** process
- **Scope:** `examples`
- **PR:** [#2182](https://github.com/Prism-Shadow/penguin-harness/pull/2182)
- **Issue:** penguin-harness-community [#87](https://github.com/Prism-Shadow/penguin-harness-community/issues/87)

[中文版](2026-12-13-qwen3-8-sft-research-plan.zh.md)

Added a proposed execution plan for the Qwen3.8 SFT recipe optimization study, with a Chinese overview and a technical protocol for implementation and review.

## Details

- Documented the fixed baseline, three rounds of candidate search, random-search comparison, independent evaluation, deliverables, and resource-dependent schedule.
- Preserved the model and data revisions, configuration example, candidate records, cost accounting, and acceptance rules in the technical appendix.
- Specified that the baseline pilot informs the primary metric, per-metric regression limits, and GPU-hour caps. Added task owner confirmation of those decisions before search. Kept the 15% savings target as a goal for the experiment.
