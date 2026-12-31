# PRFC-0045 Session Compaction Threshold

[中文版](PRFC-0045-session-compaction-threshold.zh.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent

## Summary
[summary]: #summary

A Session's compaction threshold is automatic unless its Agent sets one. The automatic value is derived when it is used, from the window of the model that serves the Session, and is never written into the Agent's config. No Session's trigger point moves: an Agent without a stored value already runs at this number.

## Motivation
[motivation]: #motivation

A Session compacts once its last request reaches the Agent's `compaction.max_context_length`. New Agents were seeded with `256000`, which causes three problems:

- **The default looks like a choice.** Nothing tells the seed from a number the owner typed. Settings show it as the owner's, and once edited there is no way back except typing the seed again or restoring the Agent's whole default config.
- **The number shown is often not the one in force.** The model's window caps it: 175,000 on a 200K window, 24,576 on 32K. The composer then warns that the window is smaller than a threshold the owner never chose.
- **The default is frozen.** Changing it would mean rewriting files that owners may have edited.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

- **Compaction reserve**: the room a compaction keeps below the window `W`. It is an eighth of `W`, at least 8,192 and at most 32,768 tokens, and never more than half of `W`.
- **Automatic compaction threshold**: `min(256,000, W - reserve(W))`, for the model serving the running context. It applies when the Agent sets no `max_context_length`.
- **Manual compaction threshold**: a positive `max_context_length` on the Agent. It replaces the 256,000, may be larger, and has the same cap.

| Context window | Automatic threshold |
| --- | --- |
| 1,000,000 | 256,000 |
| 200,000 | 175,000 |
| 32,768 | 24,576 |
| Unknown (128,000 assumed) | 112,000 |

An empty threshold in the Agent's settings means automatic and reads "Automatic", not a number, because the number depends on the model. Dragging the threshold in the composer's context panel sets a manual one, and the same panel offers the way back. `-1` turns compaction by context size off.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

- **One rule, every reader.** The Agent's compaction check, the Session's context report and the composer's gauge apply the same derivation to the running model's window. A model switch therefore moves an automatic threshold with it.
- **Absent means automatic.** Clearing the setting removes the key from the Agent's config. An update that doesn't name the threshold leaves it as it is.
- **Existing Agents.** The kernel update removes the seed from runtime settings that still equal a recorded default. All other runtime settings are kept whole: those the owner edited, and those of an Agent created with a thinking level other than the seed's, as some default models set it. A stored `256000` in them stays manual until the owner clears it. Both read as the same threshold on every window.
- **Unknown window.** A model entry without a usable window counts as 128,000.
- **The window notice** is for manual thresholds only, since an automatic one always fits.

## Invariants
[invariants]: #invariants

### The automatic threshold is never stored

> No part of the harness writes an [automatic compaction threshold](./PRFC-0045-session-compaction-threshold.md#guide-level-explanation) into an Agent's config.

A stored default can't be told from an owner's choice, which is the problem this RFC removes.

### Compaction keeps its reserve below the window

> A [compaction threshold](./PRFC-0045-session-compaction-threshold.md#guide-level-explanation), automatic or manual, never exceeds the window minus its [compaction reserve](./PRFC-0045-session-compaction-threshold.md#guide-level-explanation).

Closer to the window, a request can overflow before compaction fires, or leave no room for the summary.

## Drawbacks
[drawbacks]: #drawbacks

- A 1M-window model still compacts at about a quarter of its window unless the owner sets a number.
- Existing Agents show their seed as a manual value until the kernel update removes it. Where the update keeps the runtime settings, the owner has to clear the field, even if they never edited anything.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Window minus reserve alone.** A 1M-window model would compact at 967,232, which changes the cost and behaviour of every running Session.
- **A threshold per model.** It needs a second hand-kept number beside each window.
- **Reading a stored `256000` as automatic.** It would override owners who chose that number.
- **Doing nothing.** The default stays indistinguishable from a choice and can't be changed.

## Prior art
[prior-art]: #prior-art

pi compacts at the window minus a fixed reserve, Codex CLI at 90% of the window, and Gemini CLI at half of it. All three derive the point from the running model.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None.

## Future possibilities
[future-possibilities]: #future-possibilities

The 256,000 can now change without touching any Agent's config, for example with a model's price tiers.

---

## Changes

### v1.0.0

- Initial version.
