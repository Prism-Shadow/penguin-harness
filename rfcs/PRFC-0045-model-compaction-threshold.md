# PRFC-0045 Per-Model Automatic Compaction Threshold

[中文版](PRFC-0045-model-compaction-threshold.zh.md)

- Feature Name: `model-compaction-threshold`
- Start Date: 2026-12-01
- Related: [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md) "Cache-Write and Tiered Model Pricing" ([Prism-Shadow/penguin-harness#1981](https://github.com/Prism-Shadow/penguin-harness/pull/1981))

## Summary
[summary]: #summary

This RFC derives a Session's compaction threshold from the model that serves it, instead of from one fixed number on the Agent.

By default, a Session compacts once its last request comes within the compaction reserve of the model's context window.

When the model's pricing declares [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) and the first boundary comes before the window, the Session compacts within the reserve of that boundary instead.

The Agent's `compaction.max_context_length` becomes optional, and new Agents are no longer seeded with `256000`.

A positive value keeps its current meaning: a manual threshold, capped by the window as today.

`-1` still turns context-size compaction off.

Agents and model entries already on disk keep today's threshold until their owner runs Update kernel, clears the field, or restores the model defaults.

Under this rule, Gemini 3.1 Pro compacts at 175,000 tokens, below its 200K surcharge, while a 1M-window model without tiers compacts at 967,232 tokens instead of 256,000.

## Motivation
[motivation]: #motivation

### One Agent setting decides the threshold for most models

A Session compacts once its last request reaches the Agent's `compaction.max_context_length`.

New Agents are seeded with `256000` in their `system_config.yaml`, and an Agent without the key falls back to the same number.

The model's context window only caps that number at the window minus the compaction reserve, which is one eighth of the window, at least 8,192 and at most 32,768 tokens.

The cap only takes effect below 288,768 tokens, which is 256,000 plus the largest reserve.

In the built-in model catalog, 214 of the 251 rows with a context window are at or above that size, and 200 of them hold 1,000,000 tokens or more.

For those rows the threshold is `256000`, whichever model runs.

### The fixed number misses both price tiers and capacity

The value `256000` was chosen against three vendors' long-context boundaries: 272K for OpenAI, 200K for Gemini 3.1 Pro, and 512K for MiniMax M3.

One number cannot sit below every model's boundary, and today `256000` sits above at least two:

- **Gemini 3.1 Pro** has a 1,048,576-token window and raises its rates above 200K prompt tokens.

  A default Agent bills every request between 200,000 and 256,000 prompt tokens at the higher rate.

- **Claude Haiku 5.5** has a 1,000,000-token window and charges 5x above 100K prompt tokens.

  A default Agent pays that surcharge on every request between 100,000 and 256,000 prompt tokens.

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

- **Compaction threshold**: the size of the last request, in tokens, at which a Session compacts its context before sending the next one.

  The size is the request's total, prompt plus output, as today.

- **Compaction reserve**: the room a compaction needs below a limit.

  It is one eighth of the limit, at least 8,192 and at most 32,768 tokens, and never more than half the limit.

- **Compaction ceiling**: the smaller of the model's context window and the first boundary of its [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation).

  A model without tiers has its window as its ceiling.

- **Automatic compaction threshold**: the ceiling minus the reserve computed for the ceiling.

  It applies whenever the Agent sets no `max_context_length`.

- **Manual compaction threshold**: a positive `compaction.max_context_length` on the Agent.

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

Take a model entry with context window `W`.

When its pricing declares tiers, let `T` be the first boundary, the `above_prompt_tokens` of its first tier:

```text
reserve(n) = min(32768, max(8192, floor(n / 8)), floor(n / 2))
ceiling    = min(W, T), or W when the entry has no tiers
automatic  = ceiling - reserve(ceiling)
manual     = min(max_context_length, W - reserve(W)), when max_context_length > 0
```

The reserve is the one compaction keeps today, and the ceiling is the only new term.

`n - reserve(n)` grows with `n`, so the automatic threshold is the smaller of the window's threshold and the boundary's threshold.

It is therefore never above today's window cap.

A boundary below 4,096 tokens is ignored, the same guard an implausible window gets, and an entry without a usable window assumes 128,000 as today.

No fixed default threshold remains: an absent `max_context_length` means automatic rather than 256,000.

### Where the threshold is read

Every reader of the threshold applies the same rule to the same inputs:

- **The Agent's compaction check** reads the running model's `[[models]]` entry at every checkpoint, so a rotation to another model moves the threshold with it.

- **The Session's context report** gives the threshold for the Session's model.

- **The composer's context panel** draws that threshold, so it agrees with the server.

The window and the boundary reach the Agent through the Project config that the server seeds from the catalog, so the Agent itself still reads no model IDs or vendor names.

The composer's window notice only fires for a manual value, because an automatic threshold always fits the window.

### Agent config

`compaction.max_context_length` stays an optional integer in `system_config.yaml`, positive or `-1`.

Clearing it through the Agent config API, or leaving the "Context token threshold" field empty on the Runtime tab, removes the key and returns the Agent to the automatic threshold.

### Existing Agents and Projects

New Agents are seeded without `max_context_length`.

The seeded runtime tab changes, so the kernel advances, and Update kernel rewrites a runtime tab that still equals a recorded default, which removes the key.

A runtime tab the owner edited is kept whole, and its stored `256000` or `128000` stays a manual threshold.

Nothing tells a seeded value from one the owner chose, so no reader guesses: the owner returns such an Agent to automatic by clearing the field or by choosing the automatic threshold in the context panel's dialog.

A model entry whose pricing still has the three-bucket shape from before [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#reference-level-explanation), with no `input` rate, carries no tier information.

Its automatic threshold stays at today's `min(256000, W - reserve(W))` until Restore defaults or an edit gives the entry the current pricing shape, the same step that brings its prices up to date under PRFC-0041.

The rule stays for as long as PRFC-0041 reads three-bucket entries.

### Dependency on the PRFC-0041 tiers

The ceiling reads the tiers that [PRFC-0041](./PRFC-0041-tiered-cache-pricing.md#reference-level-explanation) adds to model entries.

An entry in the current pricing shape without tiers has its window as its ceiling, because its pricing declares it flat.

Entries priced before PRFC-0041 keep today's threshold, so whichever of the two designs an installation adopts first, no tiered model moves deeper into its surcharge.

### Corner cases

- **Boundary above the window**: the window is the ceiling, as with no tiers.

- **Prompt versus total**: tiers compare prompt tokens, while the trigger compares the last request's total including output.

  The total is never smaller, so the check errs toward compacting early.

- **Large tool results**: the reserve is headroom, not a guarantee.

  A turn whose new input exceeds the reserve can push one request past the boundary.

  That request and the compaction request after it are billed at the tier rate, and the next context starts below the boundary.

- **Unknown window**: an entry with no usable `context_window` derives from the assumed 128,000 as today, and a boundary below 128,000 still lowers the ceiling.

- **Uncosted entries**: an entry without pricing declares no tiers, so its window is its ceiling.

- **Turn-count compaction**: `max_session_turns` is unaffected.

- **Same model through different providers**: tiers belong to a catalog row, so a provider row that bills flat rates has its window as the ceiling.

## Invariants
[invariants]: #invariants

### Compaction keeps its reserve below the window

> However the threshold is chosen, automatically or by hand, a [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) still leaves the [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) free below the model's context window.

A threshold closer to the window than the reserve lets a request overflow before compaction fires, or leaves the compaction request no room for its summary.

The manual path keeps today's cap, and the automatic path never exceeds it.

### The default stays below the first rate tier

> However a model's pricing is declared, an [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) still sits a [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) below the first boundary of the [context-length rate tiers](./PRFC-0041-tiered-cache-pricing.md#guide-level-explanation) that the model's pricing declares.

Placing the trigger above that mark would let routine multi-turn growth drift into the surcharged tier and keep paying the higher rate, whereas a single-turn spike past the reserve compacts right after that turn, as noted under [Reference-level explanation](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation).

Only a [manual compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) may place the trigger above the reserve below the first boundary, because only the owner can decide that keeping a larger context across turns is worth the rate.

### The threshold follows the running model

> However an Agent moves between models, a Session without a [manual compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) still takes its [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) from the model that serves its running context.

A threshold fixed on the Agent cannot fit both a 100K surcharge and a flat 1M window.

The Agent's config says whether the threshold is automatic, and the model's window and tiers say where it sits.

## Drawbacks
[drawbacks]: #drawbacks

- Flat-priced 1M models carry nearly four times as much context per request before compacting.

  Cache reads keep most of it cheap, but a request after a cache expiry or a model switch pays the full input rate for all of it.

  Some models also answer worse deep into a long context.

  Owners who prefer the old trade-off set `max_context_length: 256000`.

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
