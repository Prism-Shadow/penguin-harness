# Backward compatibility: usage recorded before the split by modality; price tables with only the three scalars; seeded prices migrated once; Penguin Go rows keep their modality prices

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `amsp`, `core`, `server`, `web`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)

[中文版](2026-12-09-backward-compatibility.zh.md)

This batch tolerates two old shapes, from [Usage and prices by modality](2026-12-09-modality-usage.md), both read as text, migrates one: the built-in rows still priced at the previous catalog's seed are rewritten once, and keeps one temporarily: a Penguin Go row's own modality prices while the platform sends none.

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

### Scope

`.project_config.toml` pricing read by the server (`pricingRatesOf`), the models API, and the Models page.

### Do users need to do anything

No. The rows whose old price no longer fits how MMSP 0.6.0 counts them are migrated (section 3) unless the user changed their price.

### When it can be removed

There is nothing to remove: a table without sub-tables is the text-only format. The note can be dropped at 1.0.

## 3. Prices still at the previous catalog's seed

### What old shape is migrated

A built-in row whose `[models.pricing]` is exactly what the previous catalog seeded for it (the unit and the three prices, no sub-table), for every row whose seeded price changed with this batch. Two kinds would bill wrongly as they are, because MMSP 0.6.0 now counts what they bill:

- **Per-request search and fetch rows** (DeepSeek and TokenDance `deepseek-search` / `deepseek-fetch`, Penguin Go's search and fetch). Their Token prices no longer match how they are counted (calls, not Tokens), and they hold no per-call price, so their requests would cost 0.
- **Seedream rows.** They were priced at 4,096 output Tokens per image; an image is now 1,000 image Tokens, so the old price would underbill them by about four times.

The others (the Gemini Omni, Flash-Lite, 3 Flash and TTS rows, GPT Image, the transcription rows) gain the modality prices the catalog now states. A built-in row the previous catalog seeded with no price (the Gemini image and TTS rows, Nano Banana) and that still has none is included too. Each such row gets the current catalog's price, sub-tables included, once per Project as the App starts; every other field of the row is kept. A price the user changed in any way and a custom row are not touched. The run is recorded in web.db's `project_data_migrations` ledger as `2026-12-10-modality-prices` and never repeats, so a price set afterwards stands; a Project created by this version is recorded at its creation. A file that does not parse, or a write that fails, is tried again at the next start.

### Scope

The server's start (`ProjectConfigService.migrateStoredConfigs`, `seeded-price-migration.ts`) on every Project of the data root. A file read by the CLI or the SDK alone is not migrated until the server next starts.

### Do users need to do anything

No. A user who wants an old price back sets it after the migration, and it stays.

### When it can be removed

At 1.0, by whoever prepares it: `library/project/src/seeded-price-migration.ts` and its test, its call and ledger field in `ProjectConfigService`, and the line recording it in the server's `ProjectServiceProvider`.

## 4. Penguin Go rows while the platform sends no modality prices (temporary)

### What old shape is tolerated

A Penguin Go catalog whose model prices state only the three text prices, which is what the platform sends today. For such a model, authorization and sync replace only the row's text prices and keep its own `image` / `video` / `audio` / `tool` tables (a per-call price the catalog seeded or section 3 wrote, say), and compare with them kept. A model for which the platform states any modality price gets the platform's whole table, as designed.

### Scope

Penguin Go authorization and model sync (`platform-price-guard.ts`, used by `ProjectConfigService`'s platform price table).

### Do users need to do anything

No.

### When it can be removed

Once the Penguin Go platform sends modality prices, and by 1.0 at the latest: `library/project/src/platform-price-guard.ts`, its use in `ProjectConfigService`, and the platform-auth test that a text-only platform model keeps the row's modality tables.
