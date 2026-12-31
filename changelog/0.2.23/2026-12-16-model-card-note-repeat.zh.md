# Web：模型卡片价格的悬停提示不再重复价格行

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`, `docs`
- **PR:** [#2266](https://github.com/Prism-Shadow/penguin-harness/pull/2266)

[English](2026-12-16-model-card-note-repeat.md)

悬停模型卡片的价格会列出该条目的模态价格与按次价格。这些价格已全部显示在卡片上时，现在不再出提示。例如 DeepSeek 联网搜索与读取网页的卡片：价格行末已是「¥0.005/次」，提示却只写「工具调用：¥0.005/次」。模态价格在价格行上代替文本价的语音、图像模型同理。还有价格行未显示的模态价格时，悬停照常列出全部模态价格。

## 细节

- 设计：[penguin-harness-design #728](https://github.com/Prism-Shadow/penguin-harness-design/pull/728)。
