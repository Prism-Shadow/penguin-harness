# Web：模型卡片写出模态全名，价格读法与 MMSP 模型页一致

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `library/model`, `web`, `docs`, `ui-gallery`
- **PR:** [#2264](https://github.com/Prism-Shadow/penguin-harness/pull/2264)

[English](2026-12-15-modality-price-label.md)

文本价为 0 的模型卡片会改显某个模态的价格。此前这个价格前只加一个字的标签，且所有价格保留四位小数，DeepSeek ASR 因而显示为「音 ¥216.6667 / 音 ¥216.6667 / ¥0」。现在卡片的读法与 [MMSP 模型页](https://mmsp.penguin.ooo/zh/models/) 一致：「音频 ¥216.67 / 音频 ¥216.67 / ¥0」。

## 细节

- 价格前写出模态全名：中文为图像 / 视频 / 音频，英文为 image / video / audio。按次价仍以「/次」/ `/call` 结尾。
- 卡片上的价格，以及列出该行各模态价格的悬停提示，1 以上保留两位小数，1 以下保留三位有效数字，去掉末尾的 0，与 MMSP 模型页相同。只有显示做舍入：存储的价格与模型弹窗里的字段保持原有精度。
- 组件画廊的演示模型带上目录里的模态价与按次价。
- 设计：[penguin-harness-design #727](https://github.com/Prism-Shadow/penguin-harness-design/pull/727)。
