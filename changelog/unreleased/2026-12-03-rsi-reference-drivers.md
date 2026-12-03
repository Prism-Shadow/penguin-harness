# Reference L3 experiment drivers over L2 eval and a model endpoint

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-reference-drivers.zh.md)

Added reference `ExperimentDrivers`: `evaluateSide` runs every case/run through the L2 `eval.run` lifecycle, grades `final_output` against the case rubric with an OpenAI-compatible model, and returns `SideEvalOutput`; `diagnoseDefects` clusters baseline failures; `proposeCandidate` builds a validated `SkillBundle` from model files. Configuring `RSI_EXPERIMENT_MODEL_URL` and `RSI_EXPERIMENT_MODEL` makes `serve` load the reference drivers automatically. A push-only source using `target_harness` is refused until the platform mirror runner lands.
