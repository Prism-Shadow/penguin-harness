# PRFC-0045 Session Compaction Threshold

[中文版](PRFC-0045-model-compaction-threshold.zh.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent

## Summary
[summary]: #summary

This RFC makes a Session's compaction threshold automatic unless its Agent sets one: the number is derived from the model that serves the Session at use, instead of being seeded into the Agent's config.

By default, a Session compacts at an ordinary turn checkpoint once its last reported request total reaches `min(256,000, W - reserve(W))` for the running model's context window `W`.

That is the threshold every Agent without a stored value runs at today, so automatic mode changes no running Session's trigger point.

The Agent's `compaction.max_context_length` stays optional, and new Agents are no longer seeded with `256000`.

A positive integer keeps its current meaning: a manual threshold, capped by the window as today.

`-1` (or any non-positive value on disk) still turns context-size compaction off.

Seeded Agents (`256000` or `128000`) keep their stored value until their owner runs Update kernel or clears the field; Agents that already omit `max_context_length` are automatic right away.

What changes is where the number lives: it is computed for the running model, shown as automatic, and an owner who set a manual value can return to it.

## Motivation
[motivation]: #motivation

### The default is stored as if the owner chose it

A Session compacts once its last request reaches the Agent's `compaction.max_context_length`.

New Agents are seeded with `256000` in their `system_config.yaml`, and nothing on disk tells that seed from a value the owner typed.

The Agent settings page shows `256000` as a number the owner set, and once the owner edits it there is no way back to the default except typing the seed in again.

The default itself is frozen into every Agent created so far: changing it would mean rewriting files the owner may have edited by hand.

### The number shown is not the number in force

The model's context window caps the stored number at the window minus the compaction reserve: one eighth of the window, clamped between 8,192 and 32,768 tokens and capped at half the window.

The cap takes effect below 288,768 tokens, which is 256,000 plus the largest reserve.

On a 200K-window model the seeded `256000` runs as 175,000, and on a 32K local model as 24,576.

The composer's small-window notice then tells the owner that the model's window is smaller than "their" threshold, although they never chose one.

### The threshold belongs to the running model

An Agent runs many models, and an in-session switch or a context rotation moves a Session from one to another.

The effective threshold already depends on the running model's window, through the cap; the stored number only pretends otherwise.

Making the automatic value the rule lets every reader (the Agent's compaction check, the Session's context report, and the composer gauge) compute the same number from the same model entry.

pi, Codex, and Gemini CLI all compute their trigger point from the running model's window, as listed under [Prior art](#prior-art).

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Compaction threshold**: the reported token total (`token_usage.request.total`, prompt plus output) of the last completed main-session ordinary request at or above which (`>=`) a Session triggers context compaction at its turn checkpoint.

- **Compaction reserve**: the room a compaction keeps below the window.

  It is `floor(W / 8)`, clamped to `[8,192, 32,768]` and then capped at `floor(W / 2)` (so usable windows from 4,096 to 16,383 reserve half the window).

- **Automatic compaction threshold**: `min(256,000, W - reserve(W))` for the window `W` of the model serving the running context.

  It applies whenever the Agent sets no `max_context_length`.

- **Manual compaction threshold**: a positive integer `compaction.max_context_length` on the Agent.

  It replaces the automatic threshold and stays capped at the window minus the window's reserve.

### Thresholds for common windows

| Context window | Reserve | Automatic |
| --- | --- | --- |
| 1,000,000 | 32,768 | 256,000 |
| 262,144 | 32,768 | 229,376 |
| 200,000 | 25,000 | 175,000 |
| 32,768 | 8,192 | 24,576 |
| No usable window (128,000 assumed) | 16,000 | 112,000 |

Windows of 288,768 tokens or more reach the 256,000 bound.

### Leaving the threshold automatic

New Agents carry no `max_context_length`:

```yaml
compaction:
  max_session_turns: -1
  mode: summarize
  # prompt, max_rounds, reminder and handoff_note as before
```

The threshold follows the model of the running context.

A Session whose context rotates from a 200K-window model to a 1M-window model moves its threshold from 175,000 to 256,000 at the next compaction check.

On the Agent settings page, an empty "Context token threshold" field on the Runtime tab means automatic.

The field reads "Automatic" rather than a number, because the number depends on the model each Session runs.

The composer's context panel draws its compaction threshold at the automatic value for the Session's model.

### Setting a manual threshold

A positive value works as it does today:

```yaml
compaction:
  max_context_length: 600000
```

On a 1M-window model this compacts at 600,000, above the automatic bound.

On a 200K-window model the same value is capped at 175,000, as today.

`-1` turns context-size compaction off, and `max_session_turns` still applies.

Dragging the compaction threshold on the composer's context panel writes a manual value, as it does today.

Its confirmation dialog gains a way back to the automatic threshold, which removes the key.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Threshold derivation

Take a resolved model entry with integer usable context window `W = floor(context_window)` (falling back to `128,000` when `context_window` is absent or below `4,096`, matching today's usable-window rule across core, server reports, and Web gauges).

With `max_context_length` resolved from the Agent's `system_config.yaml`:

```text
reserve(n) = min(floor(n / 2), min(32768, max(8192, floor(n / 8))))
disabled   = max_context_length !== undefined && max_context_length <= 0
manual     = min(max_context_length, W - reserve(W)), when max_context_length > 0
automatic  = min(256000, W - reserve(W))
```

The reserve is the one compaction keeps today, and per-request `max_tokens` clamping continues to use `W` on its own.

No fixed number is substituted for an absent `max_context_length` before the cap: absent means automatic, and the `256,000` bound belongs to the automatic rule rather than to the Agent's config.

### Where the threshold is read

Every reader of the threshold applies the same rule to the active `(provider, model_id)` entry's `context_window` (and caches key on that entry's window as well as on the Agent's config):

- **The Agent's compaction check** evaluates `lastRequestTotal >= threshold` (using the main Session's last completed ordinary request `token_usage.request.total` when reported `> 0`, keeping `compaction_begin.reason = "context"`) against the running context's `(provider, model_id)` entry at each ordinary turn checkpoint, so switching or rotating to another model moves the threshold with it once the switch commits, and an edit to the entry's window applies at the next checkpoint.

- **The Session's context report and composer gauge** expose both the threshold mode (`automatic`, `manual`, or `disabled`) and the resolved integer token threshold for the Session's active model using the same `4,096` usable-window floor, never substituting a stale local value when disabled or unavailable.

The window reaches the Agent through the Project config that the server seeds from the catalog, so core threshold arithmetic reads no hardcoded model IDs or vendor names; editing the threshold or the window alone mutates no model-visible prompt or tool schema and preserves upstream prompt caches until compaction runs.

The composer's window notice only fires for a manual value, because an automatic threshold always fits the window.

### Agent config

`compaction.max_context_length` stays an optional integer in `system_config.yaml`: a positive integer sets a manual token threshold, `-1` disables context-size compaction (legacy `<= 0` values on disk also read as disabled), and fractional or non-integer inputs are rejected on write.

Sending `config.compaction.maxContextLength: null` to `PUT /api/projects/:projectId/agents/:agentId/config` (or leaving the "Context token threshold" field empty on the Runtime tab) deletes `max_context_length` from `system_config.yaml` and returns that Agent to automatic across its Sessions, whereas omitting `maxContextLength` in a partial update leaves the stored YAML key unchanged.

### Existing Agents and Projects

New Agents are seeded without `max_context_length`.

The seeded runtime tab changes, so `kernel_version` advances, and **Update kernel** rewrites an unedited runtime tab that still matches a recorded default seed, removing `max_context_length`.

A runtime tab the owner edited is kept whole, and its stored `256000` or `128000` stays a manual threshold until the owner clears the field or selects Automatic in the context panel's dialog; an existing Agent config that already omitted `max_context_length` uses the automatic rule right away.

A stored `256000` resolves to the same number as the automatic rule on every window, so the only visible difference before an owner acts is the mode the settings page and the context panel report.

### Corner cases

- **Prompt versus total**: the trigger compares the last completed ordinary request's total including output (`>=`), so it tends to trigger slightly before the prompt alone reaches the threshold.

- **Large tool results**: the reserve is headroom, not a hard pre-request cap.

  A turn whose new input exceeds the reserve can push a request past the window before the next checkpoint; a request the provider refuses as sent still hands the context off.

- **Unknown window**: an entry with no usable `context_window` (`< 4,096` or unset) derives from the assumed `128,000` as today.

- **Turn-count compaction**: `max_session_turns` is unaffected.

- **Same model through different providers**: the window belongs to each `(provider, model_id)` entry, so a provider row that serves a smaller window compacts earlier.

## Invariants
[invariants]: #invariants

### Compaction keeps its reserve below the window

> However an enabled threshold is chosen, automatically or by hand, a [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) never exceeds the resolved context window minus its [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation).

A threshold closer to the window than the reserve lets requests overflow before compaction fires, or leaves summarization cramped against the window.

The manual path keeps today's `W - reserve(W)` cap, and the automatic path never exceeds it.

### The automatic threshold is never stored

> No part of the harness writes an [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) into an Agent's configuration, so an Agent without `max_context_length` stays automatic until its owner sets one.

A stored default is indistinguishable from an owner's choice, which is the problem this RFC removes.

Seeding, Update kernel, the Agent config API, and the context panel either leave the key absent or write the value the owner entered.

### The threshold follows the running model

> However an Agent moves between models, a Session with context-size compaction enabled and no [manual compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) takes its [automatic compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) from the model entry serving its running context.

A number stored on the Agent cannot be right for every window the Agent runs on.

The Agent's config says whether context-size compaction is automatic, manual, or disabled, and the active model entry's window says where the automatic threshold sits.

## Drawbacks
[drawbacks]: #drawbacks

- Automatic mode keeps today's numbers, so a 1M-window model still compacts at about a quarter of its window.

  Owners who want more context before compacting set a manual value, as they do today.

- Existing Agents keep their seeded value, reported as manual, until the owner runs Update kernel or clears the field.

- The settings page and the context panel gain a third state to explain: automatic, next to manual and disabled.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Window minus reserve alone, as pi does**. A 1M-window model would compact at 967,232 instead of 256,000.

  That changes every running Session's cost and behaviour at once: a request after cache expiry pays the full input rate on a prefix nearly four times longer, and some models answer worse deep into a long context.

  Keeping the `256,000` bound makes automatic mode a change of ownership, not of numbers; raising the bound is left to a later design that can say which models it suits.

- **A fixed fraction of the window, as Codex and Gemini CLI do**. A fraction leaves more room unused on large windows than a fixed reserve does.

  Gemini CLI's default of 0.5 compresses a 1,048,576-token model at 524,288 tokens.

- **A per-model `max_context_length` in `.project_config.toml`**. It fixes the Agent-versus-model mismatch, but every catalog row would need a hand-kept number beside the window it already holds.

- **A manual value that can only lower the automatic threshold**. Codex treats its configured limit this way.

  Today a positive value means "compact here", and owners who raised it for a 1M model would silently lose that room.

  Keeping the meaning leaves every existing setting as it is.

- **Reading a stored `256000` or `128000` as automatic**. Nothing tells the seed from an owner's choice, so a deliberate setting would change without notice.

- **A one-time migration of Agent configs**. It rewrites files the owner may have edited by hand.

- **Doing nothing**. The seed stays indistinguishable from an owner's choice, the default cannot change without rewriting every Agent's file, and an owner who edits the field cannot return to the default.

## Prior art
[prior-art]: #prior-art

- **pi coding agent** compacts when `contextTokens > contextWindow - reserveTokens`, with `reserveTokens` at 16,384 by default.

  Its compaction settings add per-model `compaction.modelOverrides["provider/modelId"]`, and its documentation reserves 400,000 tokens on a 1M model so that compaction starts above 600K.

- **Codex CLI** sets `auto_compact_token_limit` to 90% of the model's context window, or to a configured per-model limit when that is lower.

- **Gemini CLI** compresses once the history reaches `model.compressionThreshold` times the model's token limit, 0.5 by default.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Per-model manual thresholds**. A `[[models]]` field like pi's `modelOverrides` would let a manual value apply to one model without following the Agent to the others.

- **A pricing-aware automatic bound**. If model entries come to record context-length rate tiers, a future pricing design could keep the automatic threshold a reserve below a model's first surcharge boundary and let flat-priced large windows use more of their window, without changing manual or disabled thresholds.

- **A check before each request**. pi also checks an estimate before every request, which would catch a large tool result before it overflows the window rather than after.

---

## Changes

### v1.0.0

- Initial version.
