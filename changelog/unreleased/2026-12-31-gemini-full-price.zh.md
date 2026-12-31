# Gemini 模型恢复按原价计费

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `model`, `docs`
- **PR:** [#2593](https://github.com/Prism-Shadow/penguin-harness/pull/2593), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[English](2026-12-31-gemini-full-price.md)

Google 的首发 5 折已经结束：Gemini 4 Argon 到 2026-11-30 为止，Gemini 3.8 Flash 和 3.6 Flash 到 2026-12-31 为止。现在新建的 Project 按标准价显示和计算，每百万 Token：Argon 输入 4 美元、输出 20 美元、缓存命中 0.20 美元；两款 Flash 输入 1.50 美元、输出 7.50 美元、缓存命中 0.15 美元，Google 分组和 OpenRouter 上都是如此。

已有这些模型的 Project 仍存着这 5 折，费用还是按一半计算。要清除它，把该模型的任一价格改掉并保存，再改回来；**恢复默认**也会清除，但同时会还原对模型的其他修改。费用在显示时才计算，所以清除后，优惠期间的用量也会按原价显示。
