# Backward compatibility in this batch

- **Date:** 2026-12-02
- **Type:** process
- **Scope:** `core`, `server`, `web`, `amsp`
- **PR:** [#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028)

[中文版](2026-12-02-backward-compatibility.zh.md)

The compatibility handling introduced for [cache-write and prompt-length tiered model pricing](2026-12-02-tiered-cache-pricing.md) is recorded here once.

## Three-bucket pricing configs and historical usage records

Three older forms exist on disk or across rolling upgrades:

- **Three-bucket `[models.pricing]` tables in `.project_config.toml` and legacy `PUT /models` bodies** (`input` omitted, including single-field `output`-only tables): `parseModelPricing` (`packages/core/src/state/model-pricing.ts`), `pricingDtoOf` and `setModels` (`library/project/src/project-config-service.ts`), `platformPricing` (`library/model/src/platform-auth-service.ts`), and `parseRowPricing` (`packages/web/src/lib/model-grouping.ts`) resolve omitted `input` from `cache_write ?? 0` at read time without rewriting existing files, and preserve stored `input` and `tiers` when a three-bucket `PUT /models` payload leaves the three legacy fields unchanged.
- **Pre-migration `usage_records` rows in `web.db`**: migration `2026-12-02-usage-records-input` adds `input INTEGER NOT NULL DEFAULT 0` with a no-op rollback so existing rows read `input = 0` and older binaries can still insert rows during a rolling update; `UsageRepo` (`library/observability/src/repos/usage.ts`) also guards prompt-tier SQL comparisons with `COALESCE(input, 0)`.
- **Historical AMSP `/v1` `token_usage` events in `.jsonl` Trace archives and cached analysis payloads** (`input` omitted): `RunCollector` (`packages/amsp/src/collect.ts`), `resume.ts` (`packages/core/src/trace/resume.ts`), `TraceService` (`library/trace/src/trace-service.ts`), and Web readers normalize omitted `input` to `0`.

## Scope

Every Project `.project_config.toml`, `web.db` database, and `.jsonl` Trace archive written before [#2028](https://github.com/Prism-Shadow/penguin-harness/pull/2028), plus mixed-version remote machine syncs.

## What you need to do

Nothing. Existing Projects keep working as stored; run **Restore defaults** or edit a model's pricing in **Model settings** if you want seeded presets created on an older build to pick up the new four-bucket catalog rates and long-context tiers.

## Lifetime

- **Three-bucket `.project_config.toml` and `PUT /models` fallback**: until 1.0. Whoever prepares 1.0 removes the `input === undefined` fallback branches in `packages/core/src/state/model-pricing.ts`, `library/project/src/project-config-service.ts`, `library/model/src/platform-auth-service.ts`, and `packages/web/src/lib/model-grouping.ts` once every supported Project config carries `input`.
- **Omitted `TokenCounts.input` in Trace archives and `DEFAULT 0` on `usage_records.input`**: permanent for AMSP `/v1` archives and historical `web.db` rows, which are never rewritten in place.
