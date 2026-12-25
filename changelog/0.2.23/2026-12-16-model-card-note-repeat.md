# Web: a model card's price hover note no longer repeats its line

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`, `docs`
- **PR:** [#2266](https://github.com/Prism-Shadow/penguin-harness/pull/2266)

[中文版](2026-12-16-model-card-note-repeat.zh.md)

Hovering a model card's prices lists the row's modality and per-call prices. When every one of them is already on the card, the note now stays off. The DeepSeek Search and Fetch cards are examples: their note was 「工具调用：¥0.005/次」 under a line ending in 「¥0.005/次」. The same holds for a speech or image model whose modality prices stand in for its text prices on the line. A row with a modality price the line does not show still lists them all on hover.

## Details

- Design: [penguin-harness-design #728](https://github.com/Prism-Shadow/penguin-harness-design/pull/728).
