# Web: model cards name a modality in full and print prices as MMSP's model page does

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `library/model`, `web`, `docs`, `ui-gallery`
- **PR:** [#2264](https://github.com/Prism-Shadow/penguin-harness/pull/2264)

[中文版](2026-12-15-modality-price-label.zh.md)

A model card whose text price is 0 shows a modality's price in its place. It used to tag that price with one character, and print every price to four decimals, so DeepSeek ASR read 「音 ¥216.6667 / 音 ¥216.6667 / ¥0」. The card now reads the way [MMSP's model page](https://mmsp.penguin.ooo/zh/models/) does: 「音频 ¥216.67 / 音频 ¥216.67 / ¥0」.

## Details

- The modality is written in full before its price: 图像 / 视频 / 音频 in Chinese, image / video / audio in English. A per-call price still ends in 「/次」 / `/call`.
- Every card price, and the hover note that lists a row's modality prices, prints two decimals from 1 up and three significant digits below, with trailing zeros dropped, as MMSP's page does. Only the display rounds: the stored price and the model dialog's fields keep their full precision.
- The component gallery's demo models carry the catalog's modality and per-call prices.
- Design: [penguin-harness-design #727](https://github.com/Prism-Shadow/penguin-harness-design/pull/727).
