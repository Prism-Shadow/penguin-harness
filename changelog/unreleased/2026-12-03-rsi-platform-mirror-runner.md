# Run platform_mirror evaluation on the L3 host

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`, `rsi-eval-cell`

[中文版](2026-12-03-rsi-platform-mirror-runner.zh.md)

The reference experiment driver now evaluates `eval_environment: "platform_mirror"` through the shared isolated eval cell instead of rejecting it. Each case run executes in the Docker cell on the L3 host, and the extracted final output is graded by the configured model. A baseline still pulls the current Skill when the source supports pull; a push-only source is evaluated without a baseline Skill. `RSI_EXPERIMENT_EVAL_IMAGE` selects the cell image and `RSI_EXPERIMENT_CODEX_HOME` (falling back to `CODEX_HOME`) supplies the `auth.json` copied into each cell.

## Fail-closed availability

`platform_mirror` answers `unsupported_capability` unless Docker, the configured eval image and a Codex `auth.json` are all present. Leftover cells from a killed process, including their credential copies, are swept at startup. `target_harness` keeps using the source adapter and is unchanged.
