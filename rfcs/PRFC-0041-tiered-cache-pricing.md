# PRFC-0041 Cache-Write and Tiered Model Pricing

[中文版](PRFC-0041-tiered-cache-pricing.zh.md)

- Feature Name: `tiered-cache-pricing`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1960](https://github.com/Prism-Shadow/penguin-harness/issues/1960)
- Implementation PR: — (carried by its own implementation pull request once this RFC lands)

## Summary
[summary]: #summary

This RFC separates plain uncached input from cache creation in token accounting and model pricing.

It also adds optional prompt-length rate tiers per model.

Usage records and [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) `TokenCounts` gain an additive `input` bucket beside `cache_read`, `cache_write`, and `output`.

This introduces no `/v1` wire break on `/api/amsp/v1`.

`ModelPricing` adds `input` and makes `cache_write` optional so it defaults to `input` when omitted.

It also accepts an ordered `tiers` list keyed by `above_prompt_tokens`.

Existing `.project_config.toml` files, `web.db` rows, and three-bucket Trace files remain valid without manual migration.

## Motivation
[motivation]: #motivation

### Uncached input and cache writes share one bucket today

PenguinHarness currently tracks token usage and pricing in three buckets: `cache_read`, `cache_write`, and `output`.

There is no separate `input` bucket for plain uncached prompt tokens that neither hit nor wrote a cache entry.

Upstream in [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol), official Anthropic and OpenAI clients fold uncached `input_tokens` and cache-creation tokens into `prompt_tokens`.

`usageToTokenCounts` in [`generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) places the entire `prompt_tokens` count into `cache_write`.

Meanwhile, [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) stores the 1.25x cache-creation price in `cache_write` for Claude and GPT-6 rows.

For example, `claude-sonnet-5-5` charges `$2.00` per million plain input tokens and `$2.50` for cache writes.

The catalog stores `2.5` in `cache_write`.

`requestCostUsd` in [`cost.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/cost.ts) then bills every uncached prompt token at that 1.25x rate.

Short prompts below the cache minimum, tokens past Anthropic breakpoints, and ordinary OpenAI cache misses are over-billed by 25%.

A turn on `claude-sonnet-5-5` with `10,100` plain input tokens and `105` output tokens with zero cache writes costs `$0.0213`.

The UI instead reports `$0.0263`.

Lowering `cache_write` to `$2.00` fixes uncached turns, but it under-bills real 1.25x or 2x cache-creation turns.

### Long-context rate tiers are omitted

Frontier models often raise per-million rates across every bucket once a request's prompt crosses a token threshold.

Claude Haiku 5.5 charges 5x above 100K prompt tokens.

Gemini 3.1 Pro charges higher rates above 200K prompt tokens.

OpenAI GPT-5.x and GPT-6 models double input and cache rates and charge 1.5x on output above 272K prompt tokens.

MiniMax M3 doubles every rate above 512K prompt tokens.

Today `ModelPricing` in [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) holds one flat rate set per model.

[`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) likewise records only each model's base tier.

Long sessions that cross those thresholds are under-billed in both per-turn Trace analysis and Cost Center summaries.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Four-bucket token accounting**: each request splits tokens into `input`, `cache_read`, `cache_write`, and `output` without overlap.

  `input` holds plain uncached prompt tokens, `cache_read` holds cache hits, and `cache_write` holds newly cached prompt tokens.

- **Model pricing**: a model's list rates per million tokens across all four buckets.

  `cache_write` is optional and defaults to `input` when omitted.

- **Context-length rate tiers**: an optional ordered list of thresholded rate overrides on a model's pricing.

  Each request selects its tier from its own prompt sum `input + cache_read + cache_write`.

### Concise configuration for flat and surcharged models

Vendors with implicit caching and no separate cache-write fee keep a three-number configuration in `.project_config.toml`:

```toml
[[models]]
provider = "google"
model_id = "gemini-4-neon"
pricing = { unit = "usd_per_mtok", input = 3, cache_read = 0.15, output = 15 }
```

Because `cache_write` is omitted, any cache-write tokens on this row are billed at `input`, which is `$3.00`.

Vendors that charge a premium for cache creation declare `cache_write` alongside `input`:

```toml
[[models]]
provider = "anthropic"
model_id = "claude-sonnet-5-5"
pricing = { unit = "usd_per_mtok", input = 2, cache_read = 0.1, cache_write = 2.5, output = 10 }
```

On the `10,100` plain input and `105` output turn with zero cache writes, `10,100` lands in `input` at `$2.00`.

The `105` reply tokens land in `output` at `$10.00`.

The reported cost is `$0.0213` instead of `$0.0263`.

Suppose a later turn writes `20,000` tokens into cache and sends `500` uncached tail tokens.

The `20,000` tokens pay `$2.50`, while the `500` tail tokens pay `$2.00`.

### Declaring long-context rate tiers

Models with prompt-length surcharges attach an ordered `tiers` list to `pricing`:

```toml
[[models]]
provider = "openai"
model_id = "gpt-6.1-sol"

[models.pricing]
unit = "usd_per_mtok"
input = 2
cache_read = 0.1
cache_write = 2.5
output = 10
tiers = [
  { above_prompt_tokens = 272000, input = 4, cache_read = 0.2, cache_write = 5, output = 15 },
]
```

Tier selection runs independently for each request.

Suppose a request sends `180,000` cached tokens and `20,000` uncached tokens, totaling `200,000` prompt tokens.

Because `200,000` does not exceed `272,000`, the request uses the base rates.

Suppose a later request in the same session sends `260,000` cached tokens and `25,000` uncached tokens.

Its `285,000` prompt tokens cross `272,000`.

Every bucket of that single request uses the matched tier: `$4.00`, `$0.20`, `$5.00`, and `$15.00`.

This whole-request step matches how upstream cloud vendors bill long-context cliff tiers.

### Web Model Settings presentation

Inside `DetailsFold` in [`model-dialog-details.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/model-dialog-details.tsx), the pricing row keeps three primary inputs: `Input`, `Cache read`, and `Output`.

Two progressive controls in [`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) keep common forms uncluttered:

- An optional `Cache write` field stays collapsed when a model has no separate write surcharge.

  It opens automatically when `cache_write` differs from `input`, or when the user toggles it on.

- An expandable `Long-context tiers` list stays hidden for flat-rate models.

  It opens when `tiers` are configured on the row or when the user clicks to add a tier.

Catalog sync via `Add new models` and `Restore defaults` in [`seed.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/seed.ts) populates `input`, `cache_write`, and `tiers`.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Upstream MMSP and core token mapping

Once [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) surfaces `cache_write_tokens` on `UsageMetadata` beside uncached `prompt_tokens` and `cached_tokens`, `usageToTokenCounts` in [`generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) maps four buckets:

```ts
input = usage.prompt_tokens ?? 0;
cache_read = usage.cached_tokens ?? 0;
cache_write = usage.cache_write_tokens ?? 0;
output = (usage.thoughts_tokens ?? 0) + (usage.response_tokens ?? 0);
total = input + cache_read + cache_write + output;
```

When an [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client reports no separate cache-creation count, `cache_write_tokens` is `null` or `0`.

All uncached prompt tokens then land in `input`.

### AMSP `/v1` and Trace record compatibility

In [`types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts), `TokenCounts` gains one optional field:

```ts
export interface TokenCounts {
  input?: number;
  cache_read: number;
  cache_write: number;
  output: number;
  total: number;
}
```

Under [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation), `/v1` permits additive optional fields on existing record payloads.

`/api/amsp/v1` streams `AmspRecord` envelopes directly, where `token_usage` records carry `TokenUsagePayload` with `session` and `request` counts.

`emptyTokenCounts` and `addTokenCounts` in [`builders.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/builders.ts) fold `input` with `0` as the fallback.

`RunCollector` in [`collect.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/collect.ts) accumulates `RunResult.usage` and `RunResult.sessionUsage` with zero `/v1` wire break.

Existing three-bucket Trace lines on disk omit `input`, and readers normalize `input` with `counts.input ?? 0`.

Every historical Trace keeps its exact recorded counts and totals without rewriting files on disk.

Total prompt volume per request equals `(counts.input ?? 0) + counts.cache_read + counts.cache_write` on both old and new records.

Long-context tier evaluation therefore works on historical Traces right away and does not block on [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) updates.

### `ModelPricing` schema and normalization in `.project_config.toml`

[`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) extends `ModelPricing` without adding any vendor knowledge to [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core):

```ts
export interface ModelPricingTier {
  above_prompt_tokens: number;
  input: number;
  cache_read: number;
  cache_write?: number;
  output: number;
}

export interface ModelPricing {
  unit: "usd_per_mtok";
  input?: number;
  cache_read: number;
  cache_write?: number;
  output: number;
  tiers?: ModelPricingTier[];
}
```

Validation and normalization rules on read:

- Every present rate field must be a finite number greater than or equal to `0`.

- Zero remains a valid `$0` rate, whereas omitting `pricing` entirely still marks the model uncosted.

- At least one of `input` or `cache_write` must be present on `ModelPricing`.

- When `input` is present and `cache_write` is omitted, effective `cacheWrite` resolves to `input`.

- When `input` is omitted on an existing three-bucket `.project_config.toml`, effective `input` resolves to `cache_write`.

- Non-empty `tiers` must be ordered by strictly increasing positive integer `above_prompt_tokens`.

- Within each tier, an omitted `cache_write` resolves to that tier's own `input`.

When `cache_write` equals `input` and was not explicitly set, writers may omit `cache_write` to keep TOML compact.

Existing `.project_config.toml` files require zero on-disk migration to load and run.

### Vendor-neutral rate evaluation and composition with discounts

[`model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model.ts) updates `PricingRates` to carry `input`, `cacheRead`, `cacheWrite`, and `output`.

`TieredRates` carries the resolved base rates together with any resolved prompt-length tiers.

For a single request with counts `input`, `cacheRead`, `cacheWrite`, and `output`:

1. Compute `promptTokens = input + cacheRead + cacheWrite`.

2. Walk `tiers` in ascending order and pick the last tier with `promptTokens > tier.abovePromptTokens`.

   Use the base tier when no threshold matches.

3. Apply any active promotion `discount` from `model_promotions` and any `offPeakDiscount` schedule from [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) multiplicatively.

   Stored config continues to hold list prices only.

4. Compute request cost in [`cost.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/cost.ts):

```ts
(counts.input * rates.input +
  counts.cacheRead * rates.cacheRead +
  counts.cacheWrite * rates.cacheWrite +
  counts.output * rates.output) / 1e6
```

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) never inspects model IDs, provider names, or hardcoded token thresholds.

All preset rates and thresholds live in [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) and `.project_config.toml`.

### `web.db` schema migration and SQL aggregation

`usage_records` in [`schema.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/db/src/schema.ts) gains `input INTEGER NOT NULL DEFAULT 0` in `SCHEMA_SQL`.

A companion migration step under [`library/db/src/migrations/steps`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/db/src/migrations/steps) matches [`2026-11-19-usage-records-purpose.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/db/src/migrations/steps/2026-11-19-usage-records-purpose.ts):

```ts
ensureColumn(db, "usage_records", "input", "INTEGER NOT NULL DEFAULT 0");
```

Following [PRFC-0007](./PRFC-0007-schema-migrations.md#guide-level-explanation), this migration declares `swapSafe: true`.

If a hot-pushed platform rolls back, the older `INSERT` omits `input` and SQLite fills `DEFAULT 0`.

Older queries ignore the new column safely.

In [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts), `UsageRepo` aggregates across all models of a project in one SQL query.

`UsageService` in [`usage-service.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/usage-service.ts) passes the project's configured model tier thresholds into `UsageRepo`, mirroring `peakExpr`.

`UsageRepo` builds a parameterized `prompt_tier` integer `CASE` expression over `input + cache_read + cache_write` in `GROUP BY`.

Untiered models evaluate `prompt_tier` to `0` and still collapse into one row per model reference.

Tiered models sum each tier's requests separately before `UsageService` prices them.

Ten `30K`-token turns never trigger a `200K` surcharge, while one `250K`-token turn is priced at its `>200K` tier.

### Corner cases

- **Zero-token failed requests**: failed requests store `0` tokens, match the base tier, and contribute `$0`.

- **Boundary equality**: vendor pricing states up to `200K` for the base tier and above `200K` for the surcharge tier.

  A prompt of `200,000` tokens therefore stays on the base tier via strict `>` comparison.

- **Tool requests**: rows where `purpose` is non-null carry no `tiers` and set unused buckets to `0`.

  Four-bucket math leaves their cost unchanged.

- **Compaction turns**: `RunCollector` folds `token_usage.request` across compaction attempts just like regular turns.

  `usage_records` and `token_usage.request` still record one entry per individual LLM attempt, so each attempt selects its tier from its own prompt size.

## Invariants
[invariants]: #invariants

### Prompt tokens partition without overlap

> However caching is reported, [four-bucket token accounting](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) places each prompt token into input, cache read, or cache write once, summing with output.

Double-counting a cache write inside uncached input corrupts both direct bucket billing and prompt-length threshold checks.

Dropping uncached tail tokens from the prompt sum breaks them the same way.

The four buckets form an exact partition of every request's billed tokens.

### Tier selection is per-request and vendor-neutral

> However long a session grows, [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) resolve from each request's own prompt volume and configured thresholds, without engine vendor rules.

Summing tokens across a session or a day before selecting a tier would over-bill short turns.

Hardcoding thresholds by model name inside the core engine would break the seam between runtime and catalog configuration.

### Omitted rates and legacy records stay readable

> However [model pricing](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) or old records omit cache-write rates, input splits, or [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation), evaluation resolves flat rates without breaking [AMSP](./PRFC-0018-amsp.md#reference-level-explanation).

Most providers charge no separate cache-write fee and need no fourth number in user config.

Existing projects already hold three-bucket config files, database rows, and Trace archives on disk.

Deterministic fallback rules let old and new data coexist cleanly.

## Drawbacks
[drawbacks]: #drawbacks

- Cost call sites across [`library/model`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/model), [`library/trace`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/trace), [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts), and [`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) grow from three buckets to four.

- `UsageRepo` in [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) gains a second SQL `CASE` grouping dimension alongside `peakExpr` when tiered models are present.

- Existing projects keep their seeded `.project_config.toml` snapshot by design.

  Presets already on disk keep legacy three-bucket numbers until the owner runs `Restore defaults` or edits the row.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Explicit optional `cache_write` vs. a multiplier field**. Vendors charge 1.25x for 5-minute TTL, 2x for 1-hour TTL, or custom gateway decimals.

  Storing an optional USD rate avoids rounding drift and defaults cleanly to `input` when omitted.

- **Whole-request cliff tiers vs. marginal bracket slicing**. Cloud providers bill the entire request at the higher rate once prompt tokens cross the threshold.

  Cliff evaluation matches actual vendor invoices instead of taxing only the tokens above the line.

- **`above_prompt_tokens` vs. `up_to_prompt_tokens`**. Keeping base rates on `pricing` leaves flat-rate models with zero tier fields.

  Listing overrides by `above_prompt_tokens` also avoids inventing an infinity sentinel for the top tier.

- **SQL `CASE` grouping vs. storing USD in `usage_records`**. Freezing USD at insert time would lock in wrong numbers when users fix a missing price.

  Grouping by `prompt_tier` in [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) preserves query-time pricing while checking thresholds per request.

- **Doing nothing**. Anthropic and GPT-6 users continue seeing 25% inflated costs on uncached prompts.

  Long-context sessions above 100K to 512K tokens continue under-reporting spend by 2x to 5x.

## Prior art
[prior-art]: #prior-art

- **Anthropic Messages API and Amazon Bedrock**. Both report `input_tokens`, `cache_read_input_tokens`, and `cache_creation_input_tokens` as three disjoint prompt counts.

  Both platforms apply whole-request long-context rate tiers based on the sum of all three counts.

- **OpenAI Responses and Chat Completions APIs**. Both report `cached_tokens` inside `input_tokens` on every turn.

  Frontier reasoning and GPT-6 models apply whole-request multipliers once prompt tokens exceed 272K.

- **Google Gemini API**. Gemini bills cached reads separately from uncached input tokens.

  It steps up both input and output per-million rates once prompt tokens exceed 200K.

- **LiteLLM and OpenRouter schemas**. Both model `input`, `cache_read`, `cache_creation`, and `output` rates alongside thresholded long-context tier objects.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Multiple cache-write TTLs in one request**. Anthropic supports both 5-minute 1.25x and 1-hour 2x cache-creation TTLs.

  The catalog records the default 5-minute rate until [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) exposes multi-TTL controls.

- **Retention horizon for three-bucket `.project_config.toml` fallback**. `input ?? cache_write` takes two lines in [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts).

  Whether to keep permanent dual-format tolerance or retire `input`-less TOML entries later remains the owner's call.

- **Compact card summary for tiered models**. Model cards in [`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) can show base rates with a `tiered` tag or hover details.

  The exact presentation will be settled during UI implementation.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Fast-mode pricing multipliers**. Models with `fast_mode = true` often pay premium priority rates.

  Recording `fast_mode` on `usage_records` could select fast-tier rates through the same per-request pipeline.

- **Batch and flex tier pricing**. Half-price batch runs could reuse the same multiplicative modifier chain alongside `discount` and `offPeakDiscount`.

- **Context-bar cost markers in the composer**. Once `.project_config.toml` stores `above_prompt_tokens`, the context bar can mark upcoming 2x or 5x threshold steps.

---

## Changes

### v1.0.0

- Initial version.
