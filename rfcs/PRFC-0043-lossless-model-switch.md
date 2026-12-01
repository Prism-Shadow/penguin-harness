# PRFC-0043 Optional Lossless In-Session Model Switching

[中文版](PRFC-0043-lossless-model-switch.zh.md)

- Feature Name: `lossless-model-switch`
- Start Date: 2026-11-30
- Related: [PRFC-0045](./PRFC-0045-model-compaction-threshold.md) "Per-Model Automatic Compaction Threshold" ([Prism-Shadow/penguin-harness#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001))

## Summary
[summary]: #summary

This RFC decouples in-session model switching from mandatory context compaction.

It adds an explicit `mode` option accepting `"auto"`, `"preserve"`, or `"compact"`, with `"auto"` as the default.

The option spans the core Session SDK, `POST /api/sessions/:sessionId/switch-model`, CLI `/switch-model`, and the Web App model picker.

Under `"preserve"`, a switch appends `session_update` to the open Trace shard without summarizing or rotating shard files.

The Session keeps its committed [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) history intact on disk and projects foreign-model reasoning, signatures, tool-call identifiers, and images in memory for [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol).

## Motivation
[motivation]: #motivation

Current model switching causes three issues in active sessions.

### Mandatory compaction erases exact code context mid-task

Today, `switchModel` on a running Session always compacts the conversation whenever at least one turn has run.

Developers often read files and run tests on a fast model first.

They then switch to a stronger reasoning model for one hard design question, and switch back to edit.

Compacting on every switch replaces raw tool outputs with a prose summary.

Exact line numbers, file diffs, and stack traces disappear, so the next model must read those files again.

### Every switch pays extra latency, extra tokens, and lost prefix caches

Before asking the next question, the user must wait and pay for a full summarization turn.

That cost applies even when only 15K tokens of a 200K context window are in use.

Switching from Model A to Model B for one turn and returning replaces earlier turns with a summary.

Model A can no longer reuse its cached prompt prefix from before the switch.

### Stranded sessions lose their history when credentials expire

When a Session's current model loses its API key or leaves configuration, the outgoing model cannot summarize.

Today, switching away falls back to a context hand-off that discards all in-memory turns.

It opens the next shard with only a `[model_switch_from]` file-path note.

The target model starts blind unless it reads raw JSONL files, even when prior turns fit its window.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Switch mode**: The policy for handling active context during an in-session switch: `"auto"`, `"preserve"`, or `"compact"`.

- **Lossless switch**: The `"preserve"` mode, which changes models inside the open Trace shard and retains every committed turn.

- **Compacting switch**: The `"compact"` mode, which summarizes or hands off active context and rotates to a new Trace shard.

- **Origin model per turn**: Each turn's origin model `provider` and `model_id`, tracked from `session_meta` and `session_update` records.

- **Wire projection**: The in-memory conversion that adapts committed Trace records before injecting history into the target model client.

### How the three modes behave

- **`"auto"`**: The default mode. It picks `"preserve"` whenever estimated context tokens fit below the target model's [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation).

  When estimated context tokens meet or exceed that threshold, `"auto"` falls back to `"compact"`.

- **`"preserve"`**: Runs a lossless switch at once without calling the outgoing model.

  When estimated context tokens meet or exceed the target threshold, it refuses upfront with `409 context_exceeds_target`.

- **`"compact"`**: Runs today's summarize-and-rotate flow when explicitly requested or when resetting a heavy conversation.

### Workflow examples

#### Fast exploration to deep reasoning and back

Suppose a user reads three modules and runs a failing test on Model A, using 18K tokens.

The user selects Model B with a 200K context window from the session toolbar.

Under `"auto"`, 18K sits well below Model B's compaction threshold, so the Session runs a lossless switch.

`session_update` lands on the current shard, and the switch finishes at once with no confirmation dialog.

Model B sees the exact file lines and test output, answers the question, and hands back to Model A.

Model A's earlier turns stay byte-for-byte intact at the shard head, preserving its cached prefix before Model B's turn.

#### Recovering a stranded session without losing context

Suppose a Session on Provider X stops mid-task because Provider X returned a `401` credential error.

The user picks a configured model on Provider Y.

Previously, Provider X could not summarize, so the switch dropped history behind a `[model_switch_from]` path note.

Under `"auto"`, the Session checks estimated tokens against Provider Y's threshold before touching Provider X.

Because the turns fit, `"preserve"` swaps straight to Provider Y and sends zero requests to Provider X.

#### Switching into a tighter local window

Suppose a Session holds 90K tokens and the user picks a local 32K model.

That target's automatic compaction threshold is 24,576 tokens.

Under `"auto"`, the Web App sees 90K exceeds 24,576 and opens the compaction confirmation dialog before running `"compact"`.

If an API caller explicitly sends `mode: "preserve"`, the server refuses with `409 context_exceeds_target` before writing anything.

### Web App and CLI experience

In the Web App model picker, selecting a target model switches immediately with no confirmation modal on zero-turn or `"preserve"` switches.

When the active context already holds committed turns and `"preserve"` applies, the picker also offers an explicit `"Compact & switch"` secondary action.

The confirmation modal warns about compaction only when `"compact"` will actually run.

In `penguin chat`, `/switch-model <provider> <model_id>` defaults to `"auto"` and accepts `--preserve` or `--compact`.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK contract and budget check

The core Session `switchModel` options accept an optional `mode` (`"auto"` | `"preserve"` | `"compact"`, defaulting to `"auto"`) alongside target `provider`, `modelId`, cancellation signal, and approval callback.

Model-switch refusal codes gain `"context_exceeds_target"`, thrown via `ModelSwitchRefusedError` before emitting any event when `"preserve"` meets or exceeds the target budget.

The target budget is the compaction threshold [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) derives for the target model's `[[models]]` entry, matching what the Agent's compaction check reads once the switch completes:

- When compaction is on, the budget is the target's automatic threshold, or the Agent's manual threshold capped at the target's window minus that window's reserve.

- When compaction is off (`max_context_length` is `-1`) and the target declares a usable context window, the ceiling is that window minus the output safety margin and minimum output token floor.

  `"preserve"` refuses with `context_exceeds_target` at or above that ceiling, whereas `"auto"` falls back to `"compact"` via context hand-off.

  When compaction is disabled and no usable target context window is declared, no finite ceiling applies and both modes select `"preserve"`.

- Estimated context tokens equal the last request's reported total tokens plus the approximate token count of any pending carry-over messages.

### In-place context swap and stranded-session control flow

A Session that has never run reassembles its initial context on the target and writes nothing to disk.

Right after a completed compaction when zero turns have run in the new context, `"auto"` and `"preserve"` swap the target context without compacting again.

When loading a Session for a switch, Trace recovery loads the full committed history from disk even if the Session was marked stranded.

When the open context already has committed turns, `switchModel` resolves `"auto"` or `"preserve"` before checking the outgoing model:

1. `switchModel` validates only the target model and compares estimated tokens against the target budget.

2. When the switch resolves to `"preserve"`, `switchModel` skips outgoing-model validation and never calls the outgoing model.

   Stranded sessions whose history fits the target budget therefore keep full turns and avoid the `[model_switch_from]` note.

3. Only when estimated tokens meet or exceed the target budget under `"auto"`, or when `mode` is `"compact"`, does `switchModel` check the outgoing model.

   If the outgoing model is unreachable on that `"compact"` path, `switchModel` writes the `[model_switch_from]` hand-off note without calling it.

4. On `"preserve"`, the core context engine retains committed message turns in memory and clears them only on compaction.

5. Context assembly pins the open shard's active system prompt instead of re-reading `AGENTS.md`, Memory, Skills, or the current date from disk.

   Pinning the system prompt matches session resume on an open shard and keeps round-trip prompt-cache prefixes valid when returning to Model A.

   The Session updates its in-memory `provider`, `model_id`, and `model_context_window` metadata without writing a new `session_meta`.

   The environment updates tool configuration, credential vault bindings, and vision fallback, keeps the existing tool-call ID allocator, and emits `tool_list_ready` if the tool list changed.

6. The context engine runs wire projection over committed history and seeds the projected messages into the target LLM client.

7. The context engine swaps the active LLM client, keeps the turn counter and pending carry-over intact, and leaves shard rotation unarmed.

8. `switchModel` appends and yields `session_update` naming the target `provider` and `model_id` on the active Trace shard.

### Zero new AMSP record types and Trace replay

Per [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation), this RFC adds zero new AMSP record types or `model_msg` fields.

Since [`#1653`](https://github.com/Prism-Shadow/penguin-harness/pull/1653), `switchModel` already writes `session_update` to the current Trace shard without opening a new shard file eagerly.

During turn-by-turn Trace replay, `session_update` is an `event_msg` that never resets accumulated history or turn counts, and any subsequent `request_begin` clears the pending model-switch marker.

Three alignments keep a shard open right after a lossless switch as well:

1. **Closing switches always record a closing compaction pair.** Reachable `"compact"` switches already write `compaction_begin` and completed `compaction_end` before `session_update`.

   During context hand-off, compaction-disabled switches emit a `mode: "discard"` compaction pair without `error_code` before `session_update`.

   When context hand-off runs because credentials on the outgoing model are missing or invalid, it stamps `error_code: "auth"` on `compaction_end`.

2. **Trailing uncompacted `session_update` records keep history open.** During Trace replay, a trailing `session_update` without a closing compaction pair no longer discards committed history for `[model_switch_from]`.

   Instead, Trace replay updates the active `provider` and `model_id` from each `session_update` while keeping committed history and turn counts intact.

3. **Trace breakdown, pricing, and fork readers follow suit.** Context breakdown readers treat only a closing compaction span as closing the shard.

   Trace pagination, cost analysis, and session fork readers track `session_update` mid-shard so turn display, per-turn pricing, and fork target models reflect each turn's model.

### Origin-model tracking and cross-provider wire projection

AMSP `thinking` records carry readable `thinking` text and optional `fidelity` for cryptographic signatures or encrypted reasoning metadata, while `inline_thinking` records carry binary or redacted reasoning state and optional `fidelity`.

`text`, `inline_data`, and `tool_call` records likewise carry optional `fidelity` for phase labels and thought signatures.

The LLM client history boundary accepts only `model_msg` records (`session_meta` and `session_update` never enter it), and the core engine never hardcodes model or vendor names.

Live execution and Trace replay therefore track each committed turn's origin `ModelRef` (`provider` and `model_id`) in memory by stable record `id` or turn envelope alongside committed history.

Keying origin metadata by stable record `id` or turn envelope survives non-mutating record clones (such as historical image folding), unlike object-identity maps (`WeakMap`) whose keys break whenever a record is cloned.

Before seeding history into the target LLM client, wire projection builds a sanitized message list in memory while leaving the on-disk Trace untouched:

- **Matching origin and target `ModelRef`**: Records pass through unchanged, keeping `thinking`, `inline_thinking`, `tool_call_id`, and `fidelity` intact for [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol).

- **Foreign origin `ModelRef`**: Opaque `fidelity` fields and foreign reasoning payloads cannot be verified across models and trigger HTTP `400` rejections or output corruption:

  - Foreign `thinking` and foreign `inline_thinking` records are omitted completely from the projected message list.

  - Committed `text`, `tool_call`, and `inline_data` records remain in place with foreign `fidelity` stripped.

  - Only if omitting foreign reasoning leaves an entire committed assistant turn with zero `text` and zero `tool_call` records does projection synthesize a minimal placeholder assistant `text` record (`"[prior reasoning omitted]"`).

  - Every `tool_call` and `tool_call_output` pair stays matched 1-to-1 in original order; when target protocol constraints require alphanumeric, length-bounded identifiers, projection normalizes foreign `tool_call_id` strings symmetrically across both sides of each pair while leaving on-disk Trace identifiers byte-for-byte unchanged.

### Non-vision target projection

When switching losslessly from a vision model to a target without vision support, prior turns may hold images.

On disk, the Trace shard keeps every `image_url`, `inline_data`, and `tool_call_output.images` payload untouched for later switches back to a vision model.

Before seeding the target LLM client, wire projection folds historical images in memory without mutating committed Trace records.

Historical `image_url` and image `inline_data` records map to text notes, and `tool_call_output` strips `images` while keeping its matched `tool_call_id`.

New image inputs after the switch follow the target Session's updated image-folding and vision-describer configuration as usual.

### HTTP API, server runtime, Web App, and CLI

- **HTTP route**: `POST /api/sessions/:sessionId/switch-model` accepts optional `mode?: "auto" | "preserve" | "compact"`, defaulting to `"auto"`.

- **Refusal status**: `ModelSwitchRefusedError` with `"context_exceeds_target"` maps to HTTP `409` with error code `"context_exceeds_target"` and plain refusal copy in the CLI.

- **Server session manager**: On `"preserve"`, the server broadcasts `session_update`, updates the Session record, clears any stranded flag, and avoids publishing `"compacting"` status.

  When `whenIdle: true` queues a switch behind an active run, the server stores `mode`, validates the target model upfront, and evaluates the context budget once the active run finishes.

- **Web App**: The model picker checks whether the shard ends with a completed compaction and compares active context tokens against the target model's compaction threshold.

  Zero-turn, freshly compacted, and `"preserve"` switches post `mode: "auto"` immediately with no confirmation dialog while keeping `"Compact & switch"` available.

  The confirmation dialog opens only when compaction or context hand-off will actually run.

- **CLI**: `/switch-model` parses `--preserve` and `--compact` and documents all three modes in command help.

## Invariants
[invariants]: #invariants

### Prior records stay immutable across lossless switches

> However many [lossless switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) occur inside an open context, every previously recorded [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) turn on the Trace shard stays byte-for-byte unchanged.

Adapting history for a target model happens only inside [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation), never by rewriting or stripping records on disk.

Opening metadata and model-update events establish the [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) while tool outputs, tool-call IDs, images, and signatures stay untouched.

Mutating Trace lines on switch would break auditability and erase native signatures and images needed when switching back.

### Replay matches live context across model updates

> Whether a session continues in memory or resumes from its Trace shard after a restart, an uncompacted [lossless switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) yields the same active model, committed history, and [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation).

Context closure belongs solely to a completed compaction span, whereas an uncompacted model update advances the model in place.

Live execution and recovery replay both track each turn's origin model by stable record or turn identity and project the open shard onto the latest model.

Without this equivalence, restarting the server after a lossless switch would silently discard history the live session still held.

### Foreign provider signatures never cross model boundaries

> Whenever [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) prepares history for a target model, opaque fidelity data and reasoning records from turns with a different [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) are never sent verbatim to the target provider.

Cryptographic thinking signatures, binary reasoning payloads, and vendor phase markers are valid only for the model reference that created them.

Wire projection omits foreign reasoning records, strips foreign fidelity data, and normalizes incompatible tool-call IDs symmetrically while preserving assistant text and 1-to-1 tool-call pairs.

Sending one provider's opaque signature or incompatible call identifier to another triggers deterministic validation errors on the first post-switch turn.

## Drawbacks
[drawbacks]: #drawbacks

A single Trace shard can now hold turns from multiple models across lossless switches.

Shard readers that previously checked `session_meta` once must track `session_update` records when attributing mid-shard turns.

Switching from Model A to Model B still writes a cold prompt cache on Model B's first turn.

Returning to Model A reuses Model A's cached prefix only up to the turn before Model B spoke.

Pre-switch budget checks rely on the outgoing model's `token_usage` and character heuristics rather than a target tokenizer.

In practice, the compaction reserve sets aside 8,192 to 32,768 tokens and absorbs normal tokenizer differences safely.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Three explicit modes with `"auto"` as the default

Defaulting to `"auto"` removes extra summarization latency, cost, and context loss while protecting smaller target windows from overflow.

Keeping `"compact"` lets users summarize bloated transcripts intentionally.

Exposing `"preserve"` gives SDK and API callers a strict fail-fast error via `409 context_exceeds_target` instead of silent compaction.

### Omitting foreign reasoning vs wrapping `<thinking>` tags into assistant text

An alternative design converts non-empty foreign `thinking` blocks into visible assistant `text` wrapped in `<thinking>…</thinking>` tags.

Injecting literal `<thinking>` tags into assistant `text` causes target models to imitate raw `<thinking>` tags inside visible user-facing replies.

It also spends context tokens on unverified foreign scratchpads whose conclusions already appear in the turn's committed `text` and `tool_call` records, and clashes with model families where `<think>` and `</think>` are special control tokens while native chat templates already strip prior-turn reasoning.

Omitting foreign `thinking` and `inline_thinking` records, and inserting `"[prior reasoning omitted]"` only when an assistant turn has neither `text` nor `tool_call` records, avoids prompt pollution and matches native multi-turn templates.

### Keeping `"preserve"` in the same Trace shard vs rotating shards

[Issue #1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962) discussed either keeping one open shard or rotating shards and copying or multi-shard-replaying prior turns.

Copying turns into a new shard duplicates JSONL lines on disk, pollutes search, and breaks message identity.

Multi-shard replay breaks the Trace invariant that one open shard holds the entire active context.

Keeping `"preserve"` in the current shard preserves that single-shard rule with zero duplicated records.

### Reusing `session_update` vs adding a new AMSP record

Adding a new switch event or stamping model fields onto every `model_msg` violates [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation).

Closing switches write `compaction_end` before `session_update`, while `"preserve"` writes `session_update` alone, so existing records suffice.

### Impact of not doing this

Every mid-task switch continues wiping exact code context, billing extra summarization tokens, breaking caches, and stranding expired-key sessions.

## Prior art
[prior-art]: #prior-art

[pi-mono](https://github.com/badlogic/pi-mono) supports in-session switching across Anthropic, OpenAI, and Gemini over one unified message list.

It preserves thinking signatures only when replaying to the matching model and strips or omits incompatible thinking across models while keeping tool-call pairs intact.

[Codex CLI](https://github.com/openai/codex) and [OpenCode](https://github.com/sst/opencode) likewise switch models in place over live history and compact only near window limits.

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) separates portable `UniMessage` items from opaque `fidelity` maps, providing a clean wire-projection boundary at the LLM client layer.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Legacy shards ending with an uncompacted `session_update`**: Before PRFC-0043, context hand-off on unreachable models left a trailing `session_update` without `compaction_end` before the next run.

  Under the new rule, resuming such a shard replays its intact turns directly onto the target model when they fit.

  Implementation review will confirm whether direct replay is preferred for those existing shards on disk.

- **Same-provider family signatures**: Core checks exact `provider` and `model_id` equality so the core engine stays free of vendor rules.

  Whether [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) later exposes family-level compatibility can evolve independently without changing Trace files.

- **Secondary `"Compact & switch"` placement**: Implementation will settle whether `"Compact & switch"` sits on each model row or in the picker footer.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Single-turn model consultation**: Workflows could ask a second model one question against full context and switch back automatically.

- **Pre-switch context-ring preview**: The model picker could show estimated window usage next to smaller candidate models before switching.

---

## Changes

### v1.0.0

- Initial draft native to this repository.
