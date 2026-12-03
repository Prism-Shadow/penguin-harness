# PRFC-0041 Cache-Write and Tiered Model Pricing

[中文版](PRFC-0041-tiered-cache-pricing.zh.md)

- Feature Name: `tiered-cache-pricing`
- Start Date: 2026-11-30
- Category: Harness / Agent

## Summary
[summary]: #summary

This RFC separates plain uncached input from cache creation in token accounting and model pricing, and adds optional prompt-length rate tiers per model.

Usage records and [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) token counts gain an optional `input` bucket beside `cache_read`, `cache_write`, and `output`, updating `@prismshadow/amsp` accumulators in step while keeping `total`, `cache_read`, and `output` unchanged.

Model `pricing` adds `input`, makes `cache_write` optional so it defaults to `input` when omitted, and accepts an ordered `tiers` list keyed by `above_prompt_tokens`.

Existing `.project_config.toml` files, `web.db` rows, and three-bucket Trace files remain valid without manual migration.

## Motivation
[motivation]: #motivation

### Uncached input and cache writes share one bucket today

PenguinHarness currently tracks token usage and pricing in three buckets: `cache_read`, `cache_write`, and `output`.

There is no separate `input` bucket for plain uncached prompt tokens that neither hit nor wrote a cache entry.

Upstream in MMSP, official Anthropic and OpenAI clients fold uncached input tokens and cache-creation tokens together into `prompt_tokens`.

The harness places that entire `prompt_tokens` count into `cache_write`, while the built-in model catalog stores the 1.25x cache-creation price in `cache_write` for Claude and GPT-6 rows.

For example, `claude-sonnet-5-5` charges `$2.00` per million plain input tokens and `$2.50` for cache writes, so the catalog stores `2.5` in `cache_write` and every uncached prompt token is billed at that 1.25x rate.

Short prompts below the cache minimum, tokens past Anthropic breakpoints, and ordinary OpenAI cache misses over-bill plain input tokens by 25%.

A turn on `claude-sonnet-5-5` with `10,100` plain input tokens and `105` output tokens with zero cache writes costs `$0.02125` (displayed as `$0.0213`), yet the UI reports `$0.0263`.

Lowering `cache_write` to `$2.00` fixes uncached turns, but under-bills real 1.25x or 2x cache-creation turns.

### Long-context rate tiers are omitted

Frontier models often raise per-million rates across every bucket once a request's prompt crosses a token threshold.

Claude Haiku 5.5 charges 5x above 100K prompt tokens.

Gemini 3.1 Pro charges higher rates above 200K prompt tokens.

OpenAI 1.05M-window GPT-5.4 and GPT-6.1 Sol SKUs double input and cache rates and charge 1.5x on output above 272K prompt tokens.

MiniMax M3 doubles every rate above 512K prompt tokens.

Today model `pricing` in `.project_config.toml` and in the built-in model catalog holds one flat rate set per model, recording only its base tier.

Long sessions that cross those thresholds are under-billed in both per-turn Trace analysis and Cost Center summaries.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Four-bucket token accounting**: each request splits tokens into `input`, `cache_read`, `cache_write`, and `output` without overlap.

  `input` holds plain uncached prompt tokens, `cache_read` holds cache hits, and `cache_write` holds provider-reported billed cache-creation tokens.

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

On the `10,100` plain input and `105` output turn with zero cache writes, `10,100` lands in `input` at `$2.00` and the `105` reply tokens land in `output` at `$10.00`.

The exact cost is `$0.02125` (displayed as `$0.0213` rather than `$0.0263`).

Suppose a later turn writes `20,000` tokens into cache and sends `500` uncached tail tokens: the `20,000` tokens pay `$2.50`, while the `500` tail tokens pay `$2.00`.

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

Suppose a request sends `180,000` cache-hit tokens and `20,000` plain uncached tokens, totaling `200,000` prompt tokens.

Because `200,000` does not exceed `272,000`, the request uses the base rates.

Suppose a later request in the same session sends `260,000` cache-hit tokens and `25,000` plain uncached tokens.

Its `285,000` prompt tokens cross `272,000`, so every bucket of that single request uses the matched tier: `$4.00`, `$0.20`, `$5.00`, and `$15.00`.

This whole-request step matches how upstream cloud vendors bill long-context cliff tiers.

### Web Model Settings presentation

In Model Settings, the pricing details section keeps three primary inputs (`Input`, `Cache read`, and `Output`) and progressively reveals optional `Cache write` and `Long-context tiers` controls when configured or enabled by the user.

Adding new catalog models or restoring defaults from the built-in catalog populates `input`, `cache_write`, and `tiers`, while editing unrelated fields on an existing model entry preserves its stored `input`, `cache_write`, and `tiers` configuration.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Upstream MMSP and core token mapping

Today MMSP reports `cached_tokens` separately while folding plain uncached input and cache-creation tokens together inside `prompt_tokens`.

At the MMSP-to-core boundary, each MMSP protocol adapter normalizes vendor usage once into four disjoint counts:

- `input` records plain uncached prompt tokens (`prompt_tokens ?? 0`), disjoint from both `cached_tokens` and `cache_write_tokens`.

- `cache_read` records prompt tokens served from cache (`cached_tokens ?? 0`).

- `cache_write` records provider-reported billed cache-creation tokens (`cache_write_tokens ?? 0`).

- `output` sums reasoning and response output tokens (`(thoughts_tokens ?? 0) + (response_tokens ?? 0)`), and `total` equals `input + cache_read + cache_write + output`.

When a provider or MMSP adapter reports no separate cache-creation count, `cache_write` is `0` and reported prompt misses land in `input`.

Shared prompt-cache hit-rate calculations across Trace analysis and Cost Center update from `cache_read / (cache_read + cache_write)` to `cache_read / promptTokens` where `promptTokens = (input ?? 0) + cache_read + cache_write` (`null` when `promptTokens === 0`), yielding identical ratios on legacy three-bucket records and accurate ratios when misses land in `input`.

### AMSP `/v1` and Trace record compatibility

`/api/amsp/v1` streams Session `AmspRecord` envelopes directly.

Token-count objects on `token_usage` records (both per-request and cumulative session counts streamed over `/api/amsp/v1`) and in on-disk Trace files gain one optional non-negative integer field, `input`, alongside `cache_read`, `cache_write`, `output`, and `total`.

`@prismshadow/amsp` `TokenCounts` and `RunCollector` update in lockstep to fold `input ?? 0`; external consumers that have not yet adopted `input` still receive exact `cache_read`, `output`, and `total`, while `cache_write` narrows from all prompt misses to billed cache writes.

Existing three-bucket Trace lines on disk omit `input`, and readers normalize omitted `input` to `0`, preserving historical token counts and totals without rewriting files on disk.

Total prompt volume per request equals `(input ?? 0) + cache_read + cache_write` on both old and new records, so long-context tier evaluation works on historical Traces as well.

### Pricing schema and normalization in `.project_config.toml`

In `.project_config.toml`, a model entry's `pricing` table with `unit = "usd_per_mtok"` carries `input` (optional on legacy three-bucket entries), `cache_read`, `cache_write` (optional), `output`, and an optional `tiers` array, where each tier entry specifies `above_prompt_tokens`, `input`, `cache_read`, optional `cache_write`, and `output`.

Validation and normalization rules on read:

- Every present rate field must be a finite number greater than or equal to `0`.

- Zero (`0`) is a valid rate on any individual bucket; a model is classified as free when every effective bucket across its base pricing and any declared `tiers` is `0`, whereas omitting `pricing` entirely marks the model uncosted.

- At least one numeric rate field must be present on `pricing`; entries that declare `tiers` must carry explicit base `input`, `cache_read`, and `output` rates.

- When `input` is present and `cache_write` is omitted, the effective cache-write rate inherits `input`.

- When `input` is omitted on an existing legacy three-bucket `.project_config.toml` entry (which carries no `tiers`), missing legacy buckets read as `0` and the effective `input` rate falls back to `cache_write ?? 0`.

- Non-empty `tiers` must be ordered by strictly increasing positive integer `above_prompt_tokens`, and each tier's omitted `cache_write` inherits that tier's own `input`.

Config writers and machine sync preserve whether `cache_write` was omitted or explicitly set (so editing `input` later keeps omitted `cache_write` inheriting the new `input`) and preserve `input` and `tiers` across unrelated model updates.

Existing `.project_config.toml` files require zero on-disk migration to load and run.

### Vendor-neutral rate evaluation and composition with discounts

For a single metered LLM attempt with resolved counts `input`, `cache_read`, `cache_write`, and `output`:

1. Compute `promptTokens = (input ?? 0) + cache_read + cache_write`.

2. Walk `tiers` in ascending order and pick the last tier with `promptTokens > above_prompt_tokens`, or the base rates when no threshold matches.

3. Apply any active model promotion discount and — when the entry's stored base and tier rates still match the built-in catalog's peak list rates — any scheduled off-peak discount for that attempt's timestamp, using one consistent rate-precision rule across catalog previews, live task stats, Trace analysis, and Cost Center.

4. Compute per-attempt cost in USD at full floating-point precision before summing across attempts and rounding only for display:

```text
cost_usd = (input * rate.input
          + cache_read * rate.cache_read
          + cache_write * rate.cache_write
          + output * rate.output) / 1_000_000
```

Live task statistics, Trace summaries, and Cost Center all price each metered attempt against its own `(provider, model_id)`, `promptTokens`, and timestamp before aggregating USD across main-session, compaction, and subagent attempts.

The pricing evaluator itself inspects no hardcoded model IDs, provider names, or token thresholds; all preset rates and thresholds come from the resolved model entry and catalog metadata.

### `web.db` schema migration and usage aggregation

In `web.db`, the `usage_records` table gains an additive `input INTEGER NOT NULL DEFAULT 0` column through an idempotent schema migration under [PRFC-0007](./PRFC-0007-schema-migrations.md#guide-level-explanation).

During a hot update ([PRFC-0015](./PRFC-0015-agent-state.md#reference-level-explanation)), in-flight tasks finishing on an older recorder continue inserting valid three-bucket rows (`input = 0`), while if a deployment rolls back to an older binary, SQL inserts and queries remain schema-safe (`DEFAULT 0`), though the older binary ignores the `input` column when computing historic cost until upgraded again.

Cost Center aggregation groups each model's usage by its matched `above_prompt_tokens` tier over `input + cache_read + cache_write` alongside existing peak/off-peak and purpose dimensions, so untiered models add zero tier splits while tiered models sum each tier's requests separately before pricing them.

Ten `30K`-token turns never trigger a `200K` surcharge, while one `250K`-token turn is priced at its `>200K` tier.

### Corner cases

- **Failed and retried attempts**: unmetered failed attempts that record `0` tokens match the base tier and contribute `$0`, whereas failed or retried attempts that report upstream `UsageMetadata` (such as truncated outputs before retry) bill their reported tokens per attempt as usual.

- **Boundary equality**: vendor pricing states up to `200K` for the base tier and above `200K` for the surcharge tier (`T` stays on the preceding tier; `T + 1` enters the higher tier via strict `>` at every threshold).

- **Purpose-tagged and synthetic-unit requests**: `purpose`-tagged LLM calls on token-priced models still evaluate that model's four-bucket pricing per attempt, whereas non-LLM tool rows using synthetic units (such as web-search or speech unit counters) carry no prompt-length `tiers` and remain separate from chat-token totals.

- **Compaction turns**: `usage_records` and per-request `token_usage` records store one entry per individual metered LLM attempt across compaction rounds, so each attempt selects its tier from its own prompt size before run or session totals sum them.

## Invariants
[invariants]: #invariants

### Prompt tokens partition without overlap

> However caching is reported, [four-bucket token accounting](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) places each reported prompt token into input, cache read, or cache write once, summing with output.

Double-counting a cache write inside uncached input corrupts both direct bucket billing and prompt-length threshold checks.

Dropping uncached tail tokens from the prompt sum or cache-hit denominator breaks them the same way.

The four buckets form an exact partition of every metered request's reported tokens.

### Tier selection is per-request and vendor-neutral

> However long a session grows, [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) resolve from each request's own prompt volume and configured thresholds, without hardcoded engine vendor rules.

Summing tokens across a session, task, or day before selecting a tier would over-bill short turns.

Hardcoding thresholds by model name inside the evaluator would break the seam between runtime and declarative pricing configuration.

### Omitted rates and legacy records stay readable

> However [model pricing](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) or historical records omit cache-write rates, input splits, or [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation), evaluation resolves each request deterministically without rewriting historical files on disk.

Most providers charge no separate cache-write fee and inherit `input` within each tier without needing a fourth number in user config, while omitting `tiers` selects base rates.

Existing projects already hold three-bucket config files, database rows, and Trace archives on disk whose `(input ?? 0) + cache_read + cache_write` prompt volume remains well-defined.

Deterministic fallback rules let legacy and four-bucket records coexist cleanly.

## Drawbacks
[drawbacks]: #drawbacks

- Token accounting, cost calculation, database aggregation, and Model Settings forms widen from three buckets to four.

- Usage aggregation gains an extra prompt-tier grouping dimension alongside peak/off-peak and purpose grouping when tiered models are present.

- Existing projects keep their seeded `.project_config.toml` snapshot by design.

  Presets already on disk keep legacy three-bucket numbers until the owner restores defaults or edits the entry.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Explicit optional `cache_write` vs. a multiplier field**. Vendors charge 1.25x for 5-minute TTL, 2x for 1-hour TTL, or custom gateway decimals.

  Storing an optional USD rate avoids rounding drift and defaults cleanly to `input` when omitted.

- **Whole-request cliff tiers vs. marginal bracket slicing**. Cloud providers bill the entire request at the higher rate once prompt tokens cross the threshold.

  Cliff evaluation matches actual vendor invoices instead of taxing only the tokens above the line.

- **`above_prompt_tokens` vs. `up_to_prompt_tokens`**. Keeping base rates on `pricing` leaves flat-rate models with zero tier fields.

  Listing overrides by `above_prompt_tokens` also avoids inventing an infinity sentinel for the top tier.

- **Query-time tier grouping vs. storing USD in `usage_records`**. Freezing USD at insert time would lock in wrong numbers when users fix a missing price.

  Grouping requests by matched prompt tier at query time preserves dynamic pricing while checking thresholds per request.

- **Doing nothing**. Anthropic and GPT-6 users continue seeing 25% inflated plain-input costs on uncached prompts.

  Long-context sessions above 100K to 512K tokens continue under-reporting spend by 2x to 5x.

## Prior art
[prior-art]: #prior-art

- **Anthropic Messages API and Amazon Bedrock Converse**. Anthropic reports `input_tokens`, `cache_read_input_tokens`, and `cache_creation_input_tokens` (and Bedrock Converse reports `inputTokens`, `cacheReadInputTokens`, and `cacheWriteInputTokens`) as three disjoint prompt counts, applying whole-request long-context rate tiers to their sum.

- **OpenAI Responses and Chat Completions APIs**. Responses reports `input_tokens_details.cached_tokens` inside `input_tokens` and Chat Completions reports optional `prompt_tokens_details.cached_tokens` inside `prompt_tokens`, with 1.05M-window GPT-5.4 and GPT-6.1 Sol SKUs stepping up rates once prompt tokens exceed 272K.

- **Google Gemini API**. Gemini bills cached reads separately from uncached input tokens and steps up both input and output per-million rates once prompt tokens exceed 200K.

- **LiteLLM and OpenRouter**. LiteLLM models `input`, `cache_read`, `cache_creation`, and `output` rates alongside thresholded long-context rate fields, and OpenRouter endpoints expose prompt-threshold rate overrides.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Multiple cache-write TTLs**. Anthropic supports 5-minute 1.25x and 1-hour 2x cache-creation TTLs, and OpenAI supports extended prompt-cache retention.

  Until multi-TTL usage breakdowns are plumbed end-to-end, `cache_write` holds a single per-model cache-write rate (defaulting to the standard 5-minute tier on Anthropic presets).

- **Retention horizon for three-bucket `.project_config.toml` fallback**. Resolving omitted `input` from `cache_write ?? 0` is a small read-time normalization rule.

  Whether to keep permanent dual-format tolerance or retire `input`-less TOML entries later remains the owner's call.

- **Compact card summary for tiered models**. How Model Settings cards summarize multi-tier entries alongside base rates will be settled during UI implementation.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Fast-mode pricing multipliers**. Models with `fast_mode = true` often pay premium priority rates.

  Recording `fast_mode` on `usage_records` could select fast-tier rates through the same per-request pipeline.

- **Batch and flex tier pricing**. Half-price batch runs could reuse the same multiplicative modifier chain alongside promotion and off-peak discounts.

- **Context-bar cost markers in the composer**. Once `.project_config.toml` stores `above_prompt_tokens`, the context bar can mark upcoming 2x or 5x threshold steps.

---

## Changes

### v1.0.0

- Initial version.
