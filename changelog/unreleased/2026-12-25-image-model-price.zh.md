# 图像模型显示图像的价格

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `model`, `docs`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2500](https://github.com/Prism-Shadow/penguin-harness/pull/2500)

[English](2026-12-25-image-model-price.md)

模型页上，图像或视频模型的输出价格现在是它生成图像或视频的价格，并标明**图像**或**视频**。以前，同时对文本收费的模型显示的是文本价格：Nano Banana 3 显示 7.50 美元，而它的图像输出是每百万 Token 30 美元。文本价格在价格的悬停提示里，按价格排序也以显示的价格为准。已记录的费用原本就按图像和视频价格计算，没有变化。
