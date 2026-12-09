# Backward compatibility: usage recorded before the split by modality; price tables with only the three scalars

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `amsp`, `core`, `server`, `web`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)

[中文版](2026-12-09-backward-compatibility.zh.md)

This batch tolerates two old shapes, from [Usage and prices by modality](2026-12-09-modality-usage.md). Both are read as text; nothing on disk is rewritten.

## 1. Usage recorded before the split by modality

### What old shape is tolerated

A `token_usage` record whose `TokenCounts` carry no `modalities`, and a `usage_records` row whose new `modalities` column is NULL: every Trace and usage row written before this change. Both read as all text with no billed tool call, so they cost exactly what they cost before. The same reading is also the format going forward (a text-only record carries no `modalities`), so nothing is migrated. A bare number in a usage bucket from an MMSP server older than 0.6.0 is read as that many text Tokens too.

### Scope

AMSP record readers and `addTokenCounts`, core's `usageToTokenCounts` and ProjectModelRequest usage, the server's usage recording and pricing, the Trace cost, and the Web App's live estimates.

### Do users need to do anything

No.

### When it can be removed

Only the bare-number reading of an MMSP server's usage is compatibility code: it can go once no supported MMSP server is older than 0.6.0, and at the latest by 1.0. A missing `modalities` stays the text-only format and is not removed.

## 2. Price tables with only the three scalars

### What old shape is tolerated

A `[models.pricing]` table with `cache_read`, `cache_write` and `output` and no `image` / `video` / `audio` / `tool` sub-table, in `.project_config.toml` and in the server's model DTO. The scalars are read as the text price and every modality is billed at it, which is the cost such a row always had. The file is not rewritten.

Two kinds of rows written by earlier versions bill differently until their prices are restored, because MMSP 0.6.0 now counts what they bill:

- **Per-request search and fetch rows** (DeepSeek and TokenDance `deepseek-search` / `deepseek-fetch`, Penguin Go's search and fetch). Their old token prices no longer match how they are counted (calls, not Tokens), and they hold no per-call price, so their requests cost 0.
- **Seedream rows.** They were priced at 4,096 output Tokens per image; an image is now 1,000 image Tokens, so the old price underbills them by about four times.

### Scope

`.project_config.toml` pricing read by the server (`pricingRatesOf`), the models API, and the Models page.

### Do users need to do anything

For the rows above: **Restore defaults** on the Models page (or enter a per-call price under **Price by modality**). Other rows need nothing.

### When it can be removed

There is nothing to remove: a table without sub-tables is the text-only format. The note can be dropped at 1.0.
