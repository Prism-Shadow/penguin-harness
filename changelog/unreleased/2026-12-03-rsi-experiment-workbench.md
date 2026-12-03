# Add the RSI Experiment Workbench plugin for L3 /console/v1

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-experiment-workbench`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[中文版](2026-12-03-rsi-experiment-workbench.zh.md)

Added `@penguinharness/rsi-experiment-workbench` under `plugins/rsi-experiment-workbench/` (`workbenches/rsi-experiment`), adapting [penguin-harness-apps#48](https://github.com/Prism-Shadow/penguin-harness-apps/pull/48) to connect to `@prismshadow/rsi-server` over `/console/v1/*`. The handler stores `{ l3_url, console_token }` in the Agent's `stateDir` (`l3-config.json`, `0600`) or reads `PENGUIN_RSI_L3_URL` and `PENGUIN_RSI_CONSOLE_TOKEN`, fails closed (`503`) when unconfigured, requires `https://` for non-loopback `l3_url` endpoints, strips browser cookies before upstream calls, and proxies SSE run events (`WorkbenchResponse.stream`) alongside source management, `pr48_legacy` / `official` benchmark import, four-stage experiment control, proof inspection, and Skill deploy/override/rollback/`proof-bundle` export.
