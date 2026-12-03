# PRFC-0045 Session Compaction Threshold

[中文版](PRFC-0045-model-compaction-threshold.zh.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent
- Related: [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md) "Cache-Write and Tiered Model Pricing" ([Prism-Shadow/penguin-harness#1981](https://github.com/Prism-Shadow/penguin-harness/pull/1981))

## Summary
[summary]: #summary

This RFC derives a Session's compaction threshold from the model that serves it, instead of from one fixed number on the Agent.

By default, a Session compacts at an ordinary turn checkpoint once its last reported request total comes within the compaction reserve of the model's context window.

When the model's pricing declares [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) and the first usable surcharge boundary comes before the window, the Session compacts within the reserve of that boundary instead.

The Agent's `compaction.max_context_length` stays optional, and new Agents are no longer seeded with `256000`.

A positive integer keeps its current meaning: a manual threshold, capped by the window as today.

`-1` (or any non-positive value on disk) still turns context-size compaction off.

Seeded Agents (`256000` or `128000`) and three-bucket model entries already on disk keep today's threshold until their owner runs Update kernel, clears the field, or updates the model entry's pricing; Agents that already omitted `max_context_length` adopt the automatic rule on four-bucket and uncosted rows immediately.

Under this rule, Gemini 3.1 Pro compacts at 175,000 tokens, below its >200K surcharge, while a 1M-window model without tiers compacts at 967,232 tokens instead of 256,000.

## Motivation
[motivation]: #motivation

### One Agent setting decides the threshold for most models

A Session compacts once its last request reaches the Agent's `compaction.max_context_length`.

New Agents are seeded with `256000` in their `system_config.yaml`, and an Agent without the key falls back to the same number.

The model's context window only caps that number at the window minus the compaction reserve: one eighth of the window, clamped between 8,192 and 32,768 tokens and capped at half the window.

The cap only takes effect below 288,768 tokens, which is 256,000 plus the largest reserve.

Across the built-in model catalog, the vast majority of rows with a context window sit at or above that size, most at 1,000,000 tokens or more.

For those rows the threshold is `256000`, whichever model runs.

### The fixed number misses both price tiers and capacity

The value `256000` was chosen against three vendors' long-context boundaries: 272K for OpenAI, 200K for Gemini 3.1 Pro, and 512K for MiniMax M3.

One number cannot sit below every model's surcharge without stranding flat-priced 1M models at a tiny fraction of their window, and today `256000` sits above at least two:

- **Gemini 3.1 Pro** has a 1,048,576-token window and raises its rates above 200K prompt tokens.

  A default Agent bills every request whose prompt sits above 200,000 up to 256,000 tokens at the higher rate.

- **Claude Haiku 5.5** has a 1,000,000-token window and charges 5x above 100K prompt tokens.

  A default Agent pays that surcharge on every request whose prompt sits above 100,000 up to 256,000 tokens.

Below the OpenAI boundary the margin is thin.

GPT-5.x and GPT-6 rows leave 16,000 tokens between `256000` and their 272K boundary, half the reserve the window cap keeps.

One large tool result after a turn that ended just under 256,000 can cross it.

Models without tiers lose capacity instead.

A 1,000,000-token model compacts at about a quarter of its window, so a long Session summarizes and rotates its context about four times as often as the window requires.

The setting also has the wrong owner.

An Agent applies the same number to every model it runs, so raising it for a flat-priced 1M model raises it for Claude Haiku 5.5 as well.

### Other agents derive the threshold from the model

pi, Codex, and Gemini CLI all compute their trigger point from the running model's window, as listed under [Prior art](#prior-art).

None of them reads price tiers.

PenguinHarness can, once [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#reference-level-explanation) records them in the catalog and in `.project_config.toml`.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Compaction threshold**: the reported token total (`token_usage.request.total`, prompt plus output) of the last completed main-session ordinary request at or above which (`>=`) a Session triggers context compaction at its turn checkpoint.

- **Compaction reserve**: the room a compaction keeps below a limit.

  It is `floor(limit / 8)`, clamped to `[8,192, 32,768]` and then capped at `floor(limit / 2)` (so usable limits from 4,096 to 16,383 reserve half the limit).

- **Compaction ceiling**: the smaller of the model's context window and the first usable surcharge boundary (`above_prompt_tokens >= 4,096` where at least one bucket rate exceeds the base rate) of its [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation).

  A four-bucket flat-priced or uncosted model has its window as its ceiling.

- **Automatic compaction threshold**: the ceiling minus the reserve computed for the ceiling (or `min(256,000, W - reserve(W))` on pre-PRFC-0041 three-bucket rows).

  It applies whenever the Agent sets no `max_context_length`.

- **Manual compaction threshold**: a positive integer `compaction.max_context_length` on the Agent.

  It replaces the automatic threshold and stays capped at the window minus the window's reserve.

### Thresholds for common models

| Model | Context window | First rate tier | Today | Automatic |
| --- | --- | --- | --- | --- |
| Claude Haiku 5.5 | 1,000,000 | above 100,000 | 256,000 | 87,500 |
| Gemini 3.1 Pro | 1,048,576 | above 200,000 | 256,000 | 175,000 |
| GPT-6.1 Sol | 1,050,000 | above 272,000 | 256,000 | 239,232 |
| 1M window, no tiers | 1,000,000 | none | 256,000 | 967,232 |
| 200K window, no tiers | 200,000 | none | 175,000 | 175,000 |
| No usable window | 128,000 assumed | none | 112,000 | 112,000 |

The three tiered models compact a reserve below their surcharge.

Gemini 3.1 Pro compacts where a 200K-window model does, because its first tier makes 200,000 its ceiling.

The 1M model without tiers uses nearly its whole window.

A model without tiers and with a window under 288,768 tokens keeps the threshold it has today.

### Leaving the threshold automatic

New Agents carry no `max_context_length`:

```yaml
compaction:
  max_session_turns: -1
  mode: summarize
  # prompt, max_rounds, reminder and handoff_note as before
```

The threshold follows the model of the running context.

A Session whose context rotates from Gemini 3.1 Pro to a flat-priced 1M model moves its threshold from 175,000 to 967,232 at the next compaction check.

On the Agent settings page, an empty "Context token threshold" field on the Runtime tab means automatic.

The field reads "Automatic" rather than a number, because the number depends on the model each Session runs.

The composer's context panel draws its compaction threshold at the automatic value for the Session's model.

### Setting a manual threshold

A positive value works as it does today:

```yaml
compaction:
  max_context_length: 600000
```

On Gemini 3.1 Pro this compacts at 600,000 and pays the rate above 200K on purpose.

On a 200K-window model the same value is capped at 175,000, as today.

`-1` turns context-size compaction off, and `max_session_turns` still applies.

Dragging the compaction threshold on the composer's context panel writes a manual value, as it does today.

Its confirmation dialog gains a way back to the automatic threshold, which removes the key.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Threshold derivation

Take a resolved model entry with integer usable context window `W = floor(context_window)` (falling back to `128,000` when `context_window` is absent or below `4,096`, matching today's usable-window rule across core, server reports, and Web gauges).

Classify the raw stored `pricing` table before read-time `input <- cache_write` normalization:

- **Legacy three-bucket entry**: `pricing` is present, omits `input`, and declares no `tiers`.

- **Current or uncosted entry**: `pricing` includes explicit `input` (with or without `tiers`), or `pricing` is absent (or output-only). When `tiers` are present, let `T` be the smallest `above_prompt_tokens >= 4,096` whose tier raises at least one bucket rate above base rates (absent when no tier qualifies).

With `max_context_length` resolved from the Agent's `system_config.yaml`:

```text
reserve(n) = min(floor(n / 2), min(32768, max(8192, floor(n / 8))))
disabled   = max_context_length !== undefined && max_context_length <= 0
manual     = min(max_context_length, W - reserve(W)), when max_context_length > 0
legacyAuto = min(256000, W - reserve(W)), on a legacy three-bucket entry
ceiling    = min(W, T), or W when T is absent
automatic  = legacyAuto on a legacy three-bucket entry, else ceiling - reserve(ceiling)
```

The reserve is the one compaction keeps today, and per-request `max_tokens` clamping continues to use `W` independently of `T`.

Because `n - reserve(n)` is non-decreasing in integer `n >= 4,096`, `ceiling - reserve(ceiling)` equals `min(W - reserve(W), T - reserve(T))` and never exceeds today's window cap.

Boundaries below `4,096` tokens are ignored (matching `MIN_USABLE_CONTEXT_WINDOW`), and non-surcharge tiers (equal or discounted rates across all buckets) do not lower `ceiling`.

No fixed global fallback remains for current entries: an absent `max_context_length` means automatic rather than `256,000`.

### Where the threshold is read

Every reader of the threshold applies the same rule to the active `(provider, model_id)` entry's `context_window` and raw `pricing` shape (and caches must include pricing/tier identity alongside `context_window`, not `context_window` alone):

- **The Agent's compaction check** evaluates `lastRequestTotal >= threshold` (using the main Session's last completed ordinary request `token_usage.request.total` when reported `> 0`, keeping `compaction_begin.reason = "context"`) against the running context's `(provider, model_id)` entry at each ordinary turn checkpoint, so switching or rotating to another model moves the threshold with it once the switch commits.

- **The Session's context report and composer gauge** expose both the threshold mode (`automatic`, `manual`, or `disabled`) and the resolved integer token threshold for the Session's active model using the same `4,096` usable-window floor, never substituting a stale local value when disabled or unavailable.

The window and the boundary reach the Agent through the Project config that the server seeds from the catalog, so core threshold arithmetic reads no hardcoded model IDs or vendor names; editing thresholds or prices alone mutates no model-visible prompt or tool schemas and preserves upstream prompt caches until compaction runs.

The composer's window notice only fires for a manual value, because an automatic threshold always fits the window.

### Agent config

`compaction.max_context_length` stays an optional integer in `system_config.yaml`: a positive integer sets a manual token threshold, `-1` disables context-size compaction (legacy `<= 0` values on disk also read as disabled), and fractional or non-integer inputs are rejected on write.

Sending `config.compaction.maxContextLength: null` to `PUT /api/projects/:projectId/agents/:agentId/config` (or leaving the "Context token threshold" field empty on the Runtime tab) deletes `max_context_length` from `system_config.yaml` and returns that Agent to automatic across its Sessions, whereas omitting `maxContextLength` in a partial update leaves the stored YAML key unchanged.

### Existing Agents and Projects

New Agents are seeded without `max_context_length`.

The seeded runtime tab changes, so `kernel_version` advances, and **Update kernel** rewrites an unedited runtime tab that still matches a recorded default seed, removing `max_context_length`.

A runtime tab the owner edited is kept whole, and its stored `256000` or `128000` stays a manual threshold until the owner clears the field or selects Automatic in the context panel's dialog; an existing Agent config that already omitted `max_context_length` uses the automatic rule right away.

A model entry whose raw stored pricing still has the pre-[PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#reference-level-explanation) three-bucket shape (no `input` key and no `tiers`) carries no tier information, so its automatic threshold stays at `min(256000, W - reserve(W))` until editing that row's pricing or running Restore defaults upgrades it to the four-bucket shape (preserving raw shape across unrelated model saves so `input` is not materialized accidentally on legacy rows).

### Dependency on the PRFC-0041 tiers

The ceiling reads the tiers that [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#reference-level-explanation) adds to model entries.

An entry in the current four-bucket pricing shape without tiers has its window as its ceiling, because its pricing declares it flat.

Three-bucket entries priced before PRFC-0041 keep today's `min(256000, W - reserve(W))` threshold, so whichever of the two designs an installation adopts first, no tiered preset moves deeper into its surcharge.

### Corner cases

- **Boundary above the window**: the window is the ceiling, as with no tiers.

- **Prompt versus total**: tiers compare prompt tokens, while the trigger compares the last completed ordinary request's total including output (`>=`).

  Because total is at least prompt tokens on that request, the comparison tends to trigger before prompt tokens alone reach the boundary.

- **Large tool results and compaction modes**: the reserve is headroom, not a hard pre-request cap.

  A turn whose new input exceeds the reserve can push a request's prompt past `T` (paying the tier rate on that request, and on any `summarize` request whose prompt also exceeds `T`), while `discard` mode defers rotation until active tool rounds finish and makes no summarization request; the next context resets history to the summary or empty state (sitting below `T` unless static prompt plus carry-over itself exceeds `T`).

- **Unknown window**: an entry with no usable `context_window` (`< 4,096` or unset) derives from the assumed `128,000` as today, and a usable surcharge boundary below `128,000` still lowers the ceiling.

- **Entries without configured pricing**: an entry that omits `pricing` declares no tiers, so its window is its ceiling (distinct from a `$0` free model whose explicit `pricing` table likewise declares flat `$0` rates unless tiered).

- **Turn-count compaction**: `max_session_turns` is unaffected.

- **Same model through different providers**: tiers belong to each `(provider, model_id)` entry, so a provider row that bills flat rates has its window as the ceiling.

## Invariants
[invariants]: #invariants

### Compaction keeps its reserve below the window

> However an enabled threshold is chosen, automatically or by hand, a [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) never exceeds the resolved context window minus its [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation).

A threshold closer to the window than the reserve lets requests overflow before compaction fires, or leaves summarization cramped against the window.

The manual path keeps today's `W - reserve(W)` cap, and the automatic path never exceeds it.

### The default stays below the first surcharge tier

> Whenever a model's pricing declares a usable surcharge boundary in its [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation), the [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) sits at least a [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) below that first boundary.

Placing the trigger above `T - reserve(T)` would let routine multi-turn growth drift past `T` and keep paying the higher rate on subsequent turns, whereas a single-turn spike past the reserve makes the Session eligible to compact at that turn's checkpoint, as noted under [Reference-level explanation](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation).

Only a [manual compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) (or disabling context-size compaction) may place the trigger above `T - reserve(T)`, because only the owner can decide that keeping a larger context across turns is worth the rate.

### The threshold follows the running model

> However an Agent moves between models, a Session with context-size compaction enabled and no [manual compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) takes its [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) from the model entry serving its running context.

A threshold fixed on the Agent cannot fit both a >100K surcharge and a flat 1M window.

The Agent's config says whether context-size compaction is automatic, manual, or disabled, and the active model entry's window and pricing shape say where the automatic threshold sits.

## Drawbacks
[drawbacks]: #drawbacks

- Flat-priced 1M models carry nearly four times as much context before compacting, while models with a 100K surcharge compact earlier (around 87,500 tokens, running summarization and starting a fresh cache prefix more often).

  On flat 1M models, cache reads keep steady turns cheap, whereas a request after cache expiry pays the full input rate on the larger prefix, and some models answer worse deep into a long context; owners who prefer `256000` can set `max_context_length: 256000`.

- The threshold now depends on pricing data, so a missing or wrong tier in a model row moves compaction as well as cost.

- Existing Agents keep their seeded value until the owner runs Update kernel or clears the field.

  Model entries priced before PRFC-0041 keep today's threshold until the owner restores or edits them.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Window minus reserve alone, as pi does**. On Gemini 3.1 Pro this compacts at 1,015,808, so every request above 200K pays the higher rate.

  The tier ceiling keeps the default within base rates, while flat-priced models still get their whole window.

- **A fixed fraction of the window, as Codex and Gemini CLI do**. A fraction leaves more room unused on large windows than a fixed reserve does, and it ignores tiers as well.

  Gemini CLI's default of 0.5 compresses a 1,048,576-token model at 524,288 tokens.

- **A per-model `max_context_length` in `.project_config.toml`**. It fixes the Agent-versus-model mismatch, but every catalog row would need a hand-kept number beside the window and prices it already holds.

- **A manual value that can only lower the automatic threshold**. Codex treats its configured limit this way.

  Today a positive value means "compact here", and owners who raised it for a 1M model would silently lose that room.

  Keeping the meaning leaves every existing setting as it is.

- **The window's reserve instead of the ceiling's**. Gemini 3.1 Pro would compact at 167,232 instead of 175,000, and Claude Haiku 5.5 at 67,232 instead of 87,500.

  Taking the reserve for the ceiling makes a tiered model behave like a model whose window is the boundary, the size the reserve was designed for.

- **Reading a stored `256000` or `128000` as automatic**. Nothing tells the seed from an owner's choice, so a deliberate setting would change without notice.

- **A one-time migration of Agent configs or model entries**. It rewrites files the owner may have edited by hand, and PRFC-0041 keeps seeded model entries as they are by design.

- **The catalog's tiers for entries that lack them**. Compaction would read a second source of tiers that cost estimates do not, and the two would disagree on the same entry.

- **Doing nothing**. Gemini 3.1 Pro and Claude Haiku 5.5 users keep paying the surcharge between the boundary and 256,000, and 1M models keep compacting at a quarter of their window.

## Prior art
[prior-art]: #prior-art

- **pi coding agent** compacts when `contextTokens > contextWindow - reserveTokens`, with `reserveTokens` at 16,384 by default.

  Its compaction settings add per-model `compaction.modelOverrides["provider/modelId"]`, and its documentation reserves 400,000 tokens on a 1M model so that compaction starts above 600K.

  Price tiers play no part.

- **Codex CLI** sets `auto_compact_token_limit` to 90% of the model's context window, or to a configured per-model limit when that is lower.

- **Gemini CLI** compresses once the history reaches `model.compressionThreshold` times the model's token limit, 0.5 by default.

None of the three reads price tiers.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Per-model manual thresholds**. A `[[models]]` field like pi's `modelOverrides` would let a manual value apply to one model without following the Agent to the others.

- **A tier marker on the context panel**. Drawing the first boundary on the composer's context panel, as [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#future-possibilities) suggests, would show why the compaction threshold sits below it.

- **A check before each request**. pi also checks an estimate before every request, which would catch a large tool result before it crosses a boundary rather than after.

---

## Changes

### v1.0.0

- Initial version.
