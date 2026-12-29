# 更新后，已退役的 Git 插件不再显示为错误

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-former-plugin.md)

0.2.21 至 0.2.23 版会在每个新项目中列出 `agent-state-git`。PenguinHarness 现已不再包含这个插件，因此更新后插件页会显示它，并报错说本机未安装。现在，插件页和日志都会略过它。项目配置仍保留这一条目，旧版本打开同一份数据时依然能找到它。
