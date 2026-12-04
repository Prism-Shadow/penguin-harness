# Add local RSI CLI onboarding, Codex skill-usage evidence, and Workbench auto-connect

- **Date:** 2026-12-04
- **Type:** feature
- **Scope:** `cli`, `rsi-adapter`, `rsi-experiment-workbench`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[中文版](2026-12-04-rsi-cli-and-workbench-onboarding.zh.md)

Added `penguin rsi up`, `penguin rsi status`, and `penguin rsi down` to `@prismshadow/penguin-cli` to start, inspect, and stop the local L3 `@prismshadow/rsi-server` and L2 `@prismshadow/rsi-adapter` stack idempotently, register the local source and tokens, install Codex hooks over `/v1/hooks`, and write a loopback-only `0600` scoped console handoff file (`workbench-handoff.json`). Added pure Codex `skill_usage` evidence detection in `@prismshadow/rsi-adapter` for explicit `$skill` invocations and completed read-only `SKILL.md` reads with `heuristic_only` visibility gaps. Updated `@penguinharness/rsi-experiment-workbench` to auto-connect from the local handoff file with explicit disconnect and reconnect controls, pick installed Skills from adapter health, list synced sessions with error reporting, extract selected sessions into `pr48_legacy` benchmarks, and offer copyable Codex verification and Skill prompts.
