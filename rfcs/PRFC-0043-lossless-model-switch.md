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

The Session keeps its committed [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) history intact on disk and projects foreign-model reasoning, signatures, tool-call identifiers, and media in memory for MMSP.

## Motivation
[motivation]: #motivation

Current model switching causes three issues in active sessions.

### Mandatory compaction erases exact code context mid-task

Today, `switchModel` on a running Session closes the open context whenever at least one turn has run, summarizing on reachable models or falling back to a hand-off note otherwise.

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

Today, switching away falls back to a context hand-off that discards all prior committed turns from active memory.

It opens the next shard with only a `[model_switch_from]` file-path note (plus any unsent user text).

The target model starts blind unless it reads raw JSONL files, even when prior turns fit its window.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Switch mode**: The policy for handling active context during an in-session switch: `"auto"`, `"preserve"`, or `"compact"`.

- **Lossless switch**: The `"preserve"` mode, which changes models inside the open Trace shard and retains every committed turn.

- **Compacting switch**: The `"compact"` mode, which summarizes or hands off active context and rotates to a new Trace shard.

- **Origin model per turn**: Each committed request span's origin model identity (`provider` and `model_id`, plus its resolved protocol connection), tracked along `session_meta` and `session_update` records.

- **Wire projection**: The in-memory conversion that adapts committed Trace records and pending carry-over inputs before injecting them into the target model client.

### How the three modes behave

- **`"auto"`**: The default mode. It picks `"preserve"` whenever the target client supports history seeding and estimated target context tokens fit below the target model's [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation).

  When estimated context tokens meet or exceed that threshold (or history seeding is unavailable), `"auto"` falls back to `"compact"`.

- **`"preserve"`**: Runs a lossless switch at once without calling the outgoing model.

  When estimated context tokens meet or exceed the target threshold, it refuses upfront with `409 context_exceeds_target`.

- **`"compact"`**: Runs today's summarize-and-rotate (or hand-off-and-rotate) flow when explicitly requested or when resetting a heavy conversation.

### Workflow examples

#### Fast exploration to deep reasoning and back

Suppose a user reads three modules and runs a failing test on Model A, using 18K tokens.

The user selects Model B with a 200K context window from the session toolbar.

Under `"auto"`, 18K sits well below Model B's compaction threshold, so the Session runs a lossless switch.

`session_update` lands on the current shard, and the switch finishes at once with no confirmation dialog.

Model B sees the exact file lines and test output, answers the question, and hands back to Model A.

Model A's earlier turns stay byte-for-byte intact at the shard head, keeping its prior request prefix eligible for upstream cache reuse under unchanged tools and settings.

#### Recovering a stranded session without losing context

Suppose a Session on Provider X stops mid-task because Provider X returned a `401` credential error.

The user picks a configured model on Provider Y.

Previously, Provider X could not summarize, so the switch dropped history behind a `[model_switch_from]` path note.

Under `"auto"`, the Session checks estimated tokens against Provider Y's threshold before touching Provider X.

When the turns fit, `"auto"` selects `"preserve"`, swapping straight to Provider Y and sending zero requests to Provider X.

#### Switching into a tighter local window

Suppose a Session holds 90K tokens and the user picks a local 32K model.

That target's automatic compaction threshold is 24,576 tokens.

In the Web App, the picker sees 90K exceeds 24,576 and opens the compaction confirmation dialog before sending `mode: "compact"`.

If an API caller explicitly sends `mode: "preserve"`, the server refuses with `409 context_exceeds_target` before committing any model change.

### Web App and CLI experience

In the Web App model picker, selecting a target model when zero turns have run or when estimated tokens fit below the target threshold sends `mode: "preserve"` immediately with no confirmation modal; if context grew concurrently and the server replies `409 context_exceeds_target`, the Web App then prompts to confirm `"compact"`.

When the active context already holds committed turns and `"preserve"` applies, the picker also offers an explicit `"Compact & switch"` secondary action (`mode: "compact"`).

The confirmation modal warns about compaction only when `"compact"` will actually run.

In `penguin chat`, `/switch-model <provider> <model_id>` defaults to `"auto"` and accepts mutually exclusive `--preserve` or `--compact`.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK contract and budget check

The core Session `switchModel` options accept an optional `mode` (`"auto"` | `"preserve"` | `"compact"`, defaulting to `"auto"`) alongside target `provider`, `modelId`, cancellation signal, and approval callback.

Model-switch refusal codes gain `"context_exceeds_target"`, thrown via `ModelSwitchRefusedError` before committing any switch event when `"preserve"` meets or exceeds the target budget (custom SDK `LLMInterface` implementations without history-seeding support likewise refuse `"preserve"` and fall back to `"compact"` under `"auto"`).

The target budget follows [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) on the target model's `[[models]]` entry, matching what the Agent's compaction check reads once the switch completes:

- When context-size compaction is enabled, the budget is the target's automatic threshold, or the Agent's manual threshold capped at the target's window minus that window's reserve.

- When context-size compaction is disabled (`max_context_length <= 0`) and the target declares a usable context window, the ceiling is that window minus the output safety margin and minimum output token floor.

  `"preserve"` refuses with `context_exceeds_target` at or above that ceiling, whereas `"auto"` falls back to `"compact"` (running configured summarization when available and reachable, or context hand-off when compaction is unconfigured, `mode` is `"discard"`, or the outgoing model is unreachable).

  When context-size compaction is disabled and no usable target context window is declared, no finite ceiling applies and both `"auto"` and `"preserve"` select `"preserve"`.

- Estimated target context tokens take the larger of the last reported prompt/request token count (when valid) and the approximate token estimate of the target's system prompt, tool definitions, projected committed history, and pending carry-over messages — preventing under-estimation when returning to a model whose native images or reasoning were folded on an intermediate turn, and accounting for pending inputs even when zero turns have committed.

### In-place context swap and stranded-session control flow

A Session that has never written a Trace file reassembles its initial context on the target (subject to the budget check on any pending input) and writes nothing to disk.

Right after a completed compaction when zero turns have run in the new context, `"auto"` and `"preserve"` swap the target context without compacting again while keeping `pendingTraceRotation` and any `pendingSummary` armed so the target's first turn opens the rotated shard cleanly.

When loading a Session for a switch, Trace recovery loads the full committed history from disk even if the Session was marked stranded.

When the open context already has committed turns, `switchModel` stages validation and projection before committing:

1. `switchModel` validates the target model, prepares the projected target context, and compares estimated target tokens against the target budget before touching the outgoing model.

2. When the switch resolves to `"preserve"`, `switchModel` skips outgoing-model validation and never calls the outgoing model.

   Stranded sessions whose history fits the target budget therefore keep full turns and avoid the `[model_switch_from]` note.

3. Only when `"auto"` falls back to `"compact"` or when `mode` is `"compact"` does `switchModel` attempt outgoing summarization (or write a hand-off closure without calling the outgoing model if its configuration or credentials are already known to be invalid).

4. On `"preserve"`, the core context engine retains canonical committed message turns in memory across multiple switches (clearing them only on compaction) so every subsequent switch projects from the intact canonical turns rather than from a stripped intermediate client view.

5. Context assembly preserves the open shard's frozen prompt snapshot (`AGENTS.md`, Memory, Skills, and `{{DATE}}`) while updating only the `# Environment` `Provider` and `Model ID` lines for the active target model.

   This gives Model B accurate runtime identity while deterministically restoring Model A's exact original system-prompt bytes when switching back to Model A.

6. The context engine runs wire projection over both committed history and pending carry-over (including any pairing backfill) and validates/seeds the target LLM client before mutating live Session state.

7. Once projection succeeds, `switchModel` appends `session_update` naming the target `provider` and `model_id` to the active Trace shard as the durable commit point (when a Trace writer is attached), swaps the active LLM client, environment bindings, and Session model metadata atomically (emitting `tool_list_ready` if tool schemas changed), keeps the turn counter intact, and yields `session_update`.

### Zero new AMSP record types and Trace replay

Persisted Trace files and `/api/amsp/v1` Session streams gain zero new AMSP record types or `model_msg` fields.

`switchModel` appends `session_update` to the current Trace shard without opening a new shard file eagerly, refining `session_update` from always closing the context to advancing the active model in place unless paired with a closing compaction span:

1. **Closing switches always record a closing compaction pair before `session_update`.** Reachable `"compact"` switches write `compaction_begin` and completed `compaction_end` before `session_update`.

   Context hand-offs that cannot summarize write a completed `summarize` compaction pair stamped with an accurate `error_code` (`"auth"` when remote authentication failed, or `"unavailable"` when local model/credential config is absent or summarization is disabled) before `session_update` so replay reconstructs the hand-off opening note deterministically; explicit `mode: "discard"` compactions write a completed `discard` pair and open empty as today.

2. **Uncompacted `session_update` records advance the model in place.** During Trace replay, `session_update` records without a closing compaction pair keep committed history and turn counts open, advancing the active `(provider, model_id)` in sequence (across consecutive switches before a request as well as after post-switch requests, so `resumeSession` always selects the latest `session_update` model rather than reverting to `session_meta`).

   If a pre-PRFC-0043 shard on disk ends with a trailing uncompacted `session_update`, replay preserves its committed turns when they fit the target model's usable context ceiling and falls back to `[model_switch_from]` closure when they exceed it.

3. **Trace breakdown, pricing, and fork readers follow the shard's `session_update` timeline.** Context breakdown readers treat only a closing compaction span as closing the shard.

   Trace pagination, per-attempt cost analysis, and session fork readers attribute each committed request span (and fork point) to the model in force from `session_meta` or the most recent preceding `session_update`, falling back gracefully when a historical model entry has since left configuration.

### Origin-model tracking and cross-provider wire projection

AMSP `thinking` records carry readable `thinking` text and optional `fidelity` for cryptographic signatures or encrypted reasoning metadata, while `inline_thinking` records carry binary or opaque redacted reasoning data and optional `fidelity`.

`text`, `inline_data`, and `tool_call` records likewise carry optional `fidelity` for phase labels and thought signatures.

The LLM client history boundary accepts only `model_msg` records (`session_meta` and `session_update` never enter it), and the core engine never hardcodes model or vendor names.

Live execution and Trace replay track each committed main-session Request span's (`request_begin` to completed `request_end`) origin identity (`provider`, `model_id`, and resolved protocol endpoint) in a turn-envelope table alongside canonical committed history, surviving non-mutating record clones. Uncommitted or interrupted partial reasoning is never forwarded as foreign reasoning across a switch.

Before seeding the target LLM client, wire projection builds a sanitized view over canonical committed history and pending carry-over while leaving the on-disk Trace untouched:

- **Matching origin and target model/connection (with valid prefix preconditions)**: Native `thinking`, `inline_thinking`, `tool_call_id`, and `fidelity` pass through to MMSP when the origin `(provider, model_id)` and resolved protocol endpoint match the target and adapter prefix preconditions (such as unchanged tool/system prefix where required for preserved thinking) hold; if prefix changes invalidate native reasoning replay even on the same model, projection falls back to stripping opaque signatures/reasoning cleanly.

- **Foreign origin model or connection**: Opaque `fidelity` data and foreign reasoning records cannot be verified across models or protocols:

  - Foreign `thinking` and foreign `inline_thinking` records are omitted from the projected message list.

  - Committed `text`, `tool_call`, and supported `inline_data` records remain in place with foreign `fidelity` stripped.

  - If omitting foreign reasoning or unsupported items leaves a committed assistant turn with zero remaining serializable content items (no non-empty `text`, `tool_call`, or supported `inline_data`), projection synthesizes a minimal non-empty assistant `text` placeholder so alternating role and tool grammars stay valid.

  - Every `tool_call` and `tool_call_output` pair (across both committed history and pending carry-over / interruption placeholders) passes through one deterministic, collision-free ID mapping: ID-paired targets map incompatible or `#n`-disambiguated foreign IDs injectively to distinct valid identifiers without colliding with existing IDs, while name-paired targets restore function names as today, leaving on-disk Trace identifiers byte-for-byte unchanged.

### Non-vision and unsupported media projection

When switching losslessly from a vision or multimodal model to a target that cannot serialize historical images or inline media blobs, prior turns or pending carry-over may hold media records.

On disk, the Trace shard keeps every `image_url`, `inline_data`, and `tool_call_output.images` payload untouched for later switches back (noting that external HTTP image URLs remain subject to remote availability, whereas embedded `inline_data` and data URLs remain self-contained).

Before seeding the target LLM client, wire projection folds unsupported historical and carry-over media in memory without mutating committed Trace records:

Historical `image_url` and unsupported `inline_data` records map to deterministic text notes in place, and `tool_call_output` strips `images` while appending a text note when `output` would otherwise become empty and preserving its mapped `tool_call_id`.

New image inputs after the switch follow the target Session's updated image-folding and vision-describer configuration as usual.

### HTTP API, server runtime, Web App, and CLI

- **HTTP route**: `POST /api/sessions/:sessionId/switch-model` accepts optional `mode?: "auto" | "preserve" | "compact"` (defaulting to `"auto"`; unknown `mode` values fail with HTTP `400`, and switching to the already-active model is a clean no-op).

- **Refusal status**: Synchronous `ModelSwitchRefusedError` with `"context_exceeds_target"` maps to HTTP `409` with error code `"context_exceeds_target"` and plain refusal copy in the CLI.

- **Server session manager**: On `"preserve"`, the server commits `session_update`, updates the Session record, clears any stranded flag, and never publishes `"compacting"` status.

  When `whenIdle: true` queues a switch (`HTTP 202`) behind an active run, the server validates `mode` and the target model upfront and evaluates the context budget once the active run finishes; if a queued `"preserve"` switch then exceeds the target budget, the switch aborts cleanly without compacting, emits a deferred refusal notification on the Session channel, and leaves the Session on its current model.

- **Web App**: Zero-turn, freshly compacted, and under-threshold picker clicks send `mode: "preserve"` immediately with no confirmation dialog while keeping an explicit `"Compact & switch"` (`mode: "compact"`) action available; if `mode: "preserve"` returns `409 context_exceeds_target`, the UI prompts to confirm `"compact"`.

- **CLI**: `/switch-model` parses mutually exclusive `--preserve` and `--compact` flags and documents all three modes in command help.

## Invariants
[invariants]: #invariants

### Prior records stay immutable across lossless switches

> However many [lossless switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) occur inside an open context, every previously recorded [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) turn on the Trace shard stays byte-for-byte unchanged.

Adapting history for a target model happens only inside [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation), never by rewriting or stripping records on disk.

Opening metadata and model-update events establish the [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) while tool outputs, tool-call IDs, media records, and signatures stay untouched.

Mutating Trace lines on switch would break auditability and erase native signatures and embedded media needed when switching back.

### Replay matches live context across model updates

> Whether a session continues in memory or resumes from its Trace shard after a restart, a committed uncompacted [lossless switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) yields the same active model, canonical committed history, and [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation).

Context closure belongs solely to a completed compaction span, whereas a committed uncompacted `session_update` advances the active model in place.

Live execution and recovery replay both track each committed request span's origin model and project the canonical shard history onto the latest active model.

Without this equivalence, restarting the server after a lossless switch would revert to the shard-header model or silently discard history the live session still held.

### Foreign model signatures never cross model boundaries

> Whenever [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) prepares history for a target model, opaque fidelity data and reasoning records whose [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) or prefix compatibility does not match the target are never sent verbatim to the target provider.

Cryptographic thinking signatures, binary or encrypted reasoning payloads, and vendor phase markers are valid only for the model connection and prefix conditions that created them.

Wire projection omits incompatible reasoning records, strips foreign fidelity data, and maps incompatible tool-call IDs injectively across history and carry-over while preserving assistant text and 1-to-1 tool-call pairs.

Sending incompatible signatures or colliding call identifiers across model boundaries causes deterministic serializer or upstream validation failures.

## Drawbacks
[drawbacks]: #drawbacks

A single Trace shard can now hold turns from multiple models across lossless switches.

Shard readers that previously checked `session_meta` once must track `session_update` records when attributing mid-shard turns, forks, and active models.

Switching from Model A to Model B still writes a cold prompt cache on Model B's first turn, and returning to Model A can reuse Model A's cached prefix only up to the turn before Model B spoke (when tools, thinking settings, and provider cache TTL permit).

Pre-switch budget checks rely on reported usage and projected character/media heuristics rather than a target-specific tokenizer, absorbed in normal use by the 2,048-to-32,768-token compaction reserve.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Three explicit modes with `"auto"` as the default

Defaulting to `"auto"` removes extra summarization latency, cost, and context loss while protecting smaller target windows from overflow (note that callers omitting `mode` now forward projected prior turns to the target provider when within budget, whereas `"compact"` summarizes first).

Keeping `"compact"` lets users summarize bloated transcripts intentionally.

Exposing `"preserve"` gives SDK, Web, and API callers a strict fail-fast `409 context_exceeds_target` refusal instead of unconfirmed compaction.

### Omitting foreign reasoning vs wrapping `<thinking>` tags into assistant text

An alternative design converts non-empty foreign `thinking` blocks into visible assistant `text` wrapped in `<thinking>…</thinking>` tags.

Injecting literal `<thinking>` tags into assistant `text` causes target models to imitate raw `<thinking>` tags inside visible user-facing replies.

It also spends context tokens on unverified foreign scratchpads and clashes with model families where `<think>` and `</think>` are special control tokens whose chat templates strip prior-turn reasoning.

Omitting foreign `thinking` and `inline_thinking` records, and inserting a minimal placeholder only when an assistant turn has no remaining serializable content items, avoids prompt pollution and keeps role alternation valid.

### Keeping `"preserve"` in the same Trace shard vs rotating shards

Rotating shards on `"preserve"` would require either copying prior turns into a new shard or replaying across multiple shards.

Copying prior turns into a new shard duplicates those records on disk and pollutes search, while multi-shard replay breaks the Trace rule that one open shard holds the entire active context.

Keeping `"preserve"` in the current shard preserves that single-shard rule with zero duplicated records.

### Reusing `session_update` vs adding a new AMSP record

Adding a dedicated switch event or stamping model fields onto every `model_msg` would widen the persisted Trace vocabulary unnecessarily.

Closing switches write a completed `compaction_end` before `session_update`, while `"preserve"` writes `session_update` alone, so existing record types suffice.

### Impact of not doing this

Every mid-task switch continues wiping exact code context, billing extra summarization tokens, breaking caches, and stranding expired-key sessions.

## Prior art
[prior-art]: #prior-art

`pi-mono` supports in-session switching across Anthropic, OpenAI, and Gemini over one unified message list, preserving native thinking signatures only for matching models while converting or stripping foreign reasoning and keeping tool-call pairs matched.

Codex CLI and OpenCode likewise switch models in place over live history (while still offering manual `/compact` commands and automatic compaction near context limits).

MMSP separates portable `UniMessage` items from opaque `fidelity` maps, providing a clean wire-projection boundary at the LLM client layer.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Same-provider family signatures**: Core checks exact `(provider, model_id)` and connection equality so the core engine stays free of vendor rules.

  Whether MMSP later exposes adapter-level family compatibility can evolve independently without changing Trace files.

- **Secondary `"Compact & switch"` placement**: Exact picker UI placement for `"Compact & switch"` will be settled during UI implementation.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Single-turn model consultation**: Workflows could ask a second model one question against full context and switch back automatically.

- **Pre-switch context-ring preview**: The model picker could show estimated window usage next to smaller candidate models before switching.

---

## Changes

### v1.0.0

- Initial draft native to this repository.
