# The Multimodal models page says once that a model is missing

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `project`, `model`, `web`

[中文](2026-12-25-multimodal-models-once.zh.md)

In Project settings › Multimodal models, every row without a model repeated the same sentence and link. Such a row now says "No model available", and one notice on top leads to the Models page. The default models dialog does the same. The rows, and dictation below them, look like the rest of Settings. Text generation without a model of its own shows the name of the default chat model it follows, also on a phone.
