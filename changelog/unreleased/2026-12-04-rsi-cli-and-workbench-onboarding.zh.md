# 新增本地 RSI CLI 一键接入、Codex skill_usage 识别与工作台自动连通

- **Date:** 2026-12-04
- **Type:** feature
- **Scope:** `cli`, `rsi-adapter`, `rsi-experiment-workbench`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[English](2026-12-04-rsi-cli-and-workbench-onboarding.md)

在 `@prismshadow/penguin-cli` 中新增 `penguin rsi up`、`penguin rsi status` 与 `penguin rsi down` 子命令，用于幂等启动、检查与停止本机 L3 `@prismshadow/rsi-server` 与 L2 `@prismshadow/rsi-adapter` 栈，自动注册本机来源与令牌、通过 `/v1/hooks` 挂载 Codex hooks，并写出仅限回环地址的 `0600` 作用域控制台交接文件（`workbench-handoff.json`）。在 `@prismshadow/rsi-adapter` 中新增独立的 Codex `skill_usage` 证据提取模块，识别用户显式 `$skill` 调用与已完成的只读 `SKILL.md` 读取并标注 `heuristic_only` 可见性缺口。在 `@penguinharness/rsi-experiment-workbench` 中支持本机交接文件自动连通与显式断开/重连、基于适配器健康信息的 Skill 下拉选择、带错误透出的同步会话视图、从已选会话提取 `pr48_legacy` Benchmark 题库以及可复制的 Codex 验证与 Skill 测试提示词。
