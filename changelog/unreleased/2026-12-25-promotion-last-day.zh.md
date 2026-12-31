# 写明截止日的促销会自动结束

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `model`, `docs`
- **PR:** [#2593](https://github.com/Prism-Shadow/penguin-harness/pull/2593), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[English](2026-12-25-promotion-last-day.md)

模型目录里的促销可以写明最后一天。从第二天起，新建 Project、**同步新增模型**和**恢复默认**都会按原价加入该模型，无需更新 PenguinHarness。最先使用它的是 Gemini 3.8 Flash 和 3.6 Flash 的 5 折，Google 和 OpenRouter 上都持续到 2026-12-31。已有这些模型的 Project 会一直保留这 5 折，直到你修改价格或使用**恢复默认**。
