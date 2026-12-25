# Gemini 4 Argon 恢复按原价计费

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `model`, `docs`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2500](https://github.com/Prism-Shadow/penguin-harness/pull/2500)

[English](2026-12-25-argon-discount-ended.md)

Google 给 Gemini 4 Argon 的首发 5 折已于 2026-11-30 结束，而目录里的 Google 分组仍带着这 5 折。现在新建的 Project 按标准价显示和计算：每百万 Token 输入 4 美元、输出 20 美元、缓存命中 0.20 美元。

已有这个 Google 条目的 Project 仍存着这 5 折，费用还是按一半计算。要清除它，把该条目的任一价格改掉并保存，再改回来；**恢复默认**也会清除，但同时会还原对模型的其他修改。费用在显示时才计算，所以清除后，12 月以前的用量也会按原价显示。
