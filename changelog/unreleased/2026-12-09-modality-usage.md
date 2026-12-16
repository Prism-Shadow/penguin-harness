# Usage and prices by modality

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `web`, `docs`, `landing`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)
- **Breaking:** yes — the events a ProjectModelRequests stream yields carry MMSP 0.6.0's usage by modality

[中文版](2026-12-09-modality-usage.zh.md)

Usage and cost now tell text apart from images, video, audio and billed tool calls, following MMSP 0.6.0, which splits every usage bucket by modality.

- **Usage records.** AMSP `TokenCounts` gains an optional `modalities` field: `cache_read`, `cache_write` and `output`, each split into `text`, `image`, `video`, `audio` Tokens and `tool`, the number of billed tool calls (a web search, a fetch; output only). The three sums stay the sums of the Tokens and `total` their sum, so a reader that knows nothing of the split reads what it always read. A record that is all text carries no `modalities` and is byte for byte what it was. The usage database keeps the split in a new `usage_records.modalities` column.
- **Prices.** A model row's `[models.pricing]` keeps its three scalars as the text price and gains optional `[models.pricing.image]`, `.video` and `.audio` tables with the same three keys, and `[models.pricing.tool]` `output`, USD per billed call. A modality without its own price is billed at the text price; a tool call without one is not billed. Cost is MMSP's formula: each modality's Tokens at their price per million, plus each call at the per-call price. Promotions and the DeepSeek off-peak tier take their share off every price in the table.
- **Built-in catalog.** Image, speech, transcription, video and search rows carry the prices MMSP's registry lists for them by modality: Nano Banana and the Gemini image models price image output, the TTS models audio output, the transcription models audio input, GPT Image both, Seedream per image Token (OpenRouter's Seedream 5.5 also per reference image sent, and marked as reading images), and the DeepSeek and TokenDance search and fetch tools per call. A Project's built-in rows still holding the previous catalog's price are given the new one once, as the App starts; see [2026-12-09-backward-compatibility.md](2026-12-09-backward-compatibility.md).
- **Penguin Go.** Authorization and model sync write the platform's whole price table onto the rows it lists: the text prices and, where the platform states them, its image, video, audio and per-call prices, replacing the row's table. A promotion takes its fraction off every price in it. Until the platform sends modality prices, a model it prices by text alone keeps the row's own modality prices (temporary; see the backward-compatibility entry).
- **Plugins.** `ProjectModelRequestEnd`, how a plugin's ProjectModelRequest ends, keeps `usage` one number per bucket (the bucket's Tokens; a billed tool call is not one) and gains `usageByModality`, MMSP's usage split by modality, which the host records.
- **Models page.** Cards show the text prices; a bucket whose text price is 0 while a modality has one shows that price with a short tag, and hovering the prices lists every modality price. The model dialog edits them under **Price by modality**, which opens on its own when the row has any.
- **Live estimates.** The toolbar cost chip and the per-Task footer price the split the same way the server does.
- **MMSP 0.6.0 clients.** MMSP's new `dashscope-video` client (DashScope video synthesis) gets its protocol path, and a model on it is offered for video generation only.
- **MMSP 0.6.1.** The Harness requires MMSP 0.6.1. Its `mmsp` client reads the per-bucket numbers a server still on MMSP 0.5 (Penguin Go) sends as text Tokens itself, in events and in error envelopes alike, so the Harness no longer reads them.

## Compatibility

The events a plugin reads from a ProjectModelRequests stream are MMSP's: with MMSP 0.6.0 a stop event's `usage_metadata` buckets are `ModalityCounts` objects rather than numbers. A plugin that reads them as numbers reads `ProjectModelRequestEnd.usage` instead, or sums a bucket with MMSP's `sumModalityCounts`. Old Traces, usage rows and price tables are read as before; see [2026-12-09-backward-compatibility.md](2026-12-09-backward-compatibility.md).
