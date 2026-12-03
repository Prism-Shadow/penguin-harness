# Data compatibility

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `server`, `core`, `model-catalog`
- **PR:** [#2035](https://github.com/Prism-Shadow/penguin-harness/pull/2035)
- **Issue:** [#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)

[中文版](2026-12-03-backward-compatibility.zh.md)

## Compatibility

### `thinking_levels` on `.project_config.toml` files from before PRFC-0040

Models without stored `thinking_levels` on a generic or relay protocol now default to `[]`, which would have turned thinking off for rows saved before the field existed. The server backfills such a file once, on its first read (and in the App's startup read of every Project), before anything else opens it:

- A built-in preset still on its catalog route gets the catalog's levels, as **Restore defaults** would write them.
- Any other row whose client sent a thinking level before keeps that behavior: all five positive tiers on `openai-responses`, `ant-messages`, `google-genai`, `mmsp` and the vLLM adapter, and the client's own set on an official client pointed at a custom `base_url`.
- `openai-chat` rows, non-chat rows and rows that already store `thinking_levels` are left as written.

The file is then stamped `thinking_levels_backfilled = true`, which core's typed loader carries through, and every file the server writes from this release on carries it too (new Projects included), so a row added or cleared afterwards, through the server or the CLI, keeps the opt-in default. A relay that rejected `xhigh` or `max` before still does until its row's `thinking_levels` is narrowed in **Models → Details**. A file read only by the CLI or the SDK is backfilled when a server first reads it.

#### Lifetime

Remove at the 0.3.0 release preparation, by whoever prepares it, together with the migrations in [the 0.2.17 entry](../0.2.17/2026-10-15-backward-compatibility.md): `migrateThinkingLevels` and its call in `ProjectConfigService.readTable`, the stamp in `ProjectConfigService.writeRaw`, core's `THINKING_LEVELS_BACKFILLED_KEY` and its passthrough in `projectConfigFromTable`, and server `thinking-levels-backfill.test.ts`. A stamp left in a file is harmless afterwards.
