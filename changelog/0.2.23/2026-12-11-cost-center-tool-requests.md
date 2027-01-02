# Cost Center: tool requests get their own overview and readable names

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `web`
- **PR:** [#2171](https://github.com/Prism-Shadow/penguin-harness/pull/2171)

[中文版](2026-12-11-cost-center-tool-requests.zh.md)

The summary cards no longer carry the "Incl. tool requests" row. The "Tool requests" section below the charts now opens with its own overview, and each tool is named in words instead of by its operation id.

## Details

- The section's overview gives the range's tool requests in all: their count and their cost. An unpriced row marks the overview's cost with the same asterisk. The per-purpose rows follow, costliest first, as before.
- The summary cards' Requests and Cost still include the tool requests; only the separate row is gone.
- Each multimodal-tools operation has a zh/en name, the same as in Settings: text generation, image understanding, web search, fetch a web page, image generation, video generation, speech synthesis, speech recognition, polish dictation and read aloud (`s2t` → Speech recognition / 语音识别). A purpose the app does not know shows its operation id, and the row's tooltip keeps the raw purpose.
- The ui-gallery's Cost Center demo gains a speech-recognition row.
