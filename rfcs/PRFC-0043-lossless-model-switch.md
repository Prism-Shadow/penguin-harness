# PRFC-0043 Optional Lossless In-Session Model Switching

[中文版](PRFC-0043-lossless-model-switch.zh.md)

- Feature Name: `lossless-model-switch`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962)
- Implementation PR: — (carried by its own implementation pull request once this RFC lands)

## Summary
[summary]: #summary

This RFC decouples in-session model switching in [`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts) from mandatory context compaction.

It adds an explicit `mode` option accepting `"auto"`, `"preserve"`, or `"compact"`, with `"auto"` as the default.

The option spans the core SDK, `POST /api/sessions/:sessionId/switch-model`, CLI `/switch-model`, and the Web App picker.

Under `"preserve"`, a switch appends `session_update` to the open Trace shard without summarizing or rotating files.

The Session keeps its committed [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) history intact and sanitizes foreign-model signatures and images for [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol).

## Motivation
[motivation]: #motivation

Current model switching causes three issues in active sessions.

### Mandatory compaction erases exact code context mid-task

Today, `Session.switchModel` in [`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts#L1057-L1119) always compacts the conversation whenever `sessionTurns > 0`.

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

Today, `Session.switchModel` falls back to `handOverContext` and discards all in-memory turns.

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

- **`"auto"`**: The default mode. It picks `"preserve"` whenever estimated context tokens fit below the target model's effective compaction threshold.

  When estimated context tokens meet or exceed that threshold, `"auto"` falls back to `"compact"`.

- **`"preserve"`**: Runs a lossless switch at once without calling the outgoing model.

  When estimated context tokens meet or exceed the target threshold, it refuses upfront with `409 context_exceeds_target`.

- **`"compact"`**: Runs today's summarize-and-rotate flow when explicitly requested or when resetting a heavy conversation.

### Workflow examples

#### Fast exploration to deep reasoning and back

Suppose a user reads three modules and runs a failing test on Model A, using 18K tokens.

The user selects Model B with a 200K context window from the session toolbar.

Under `"auto"`, 18K sits well below Model B's compaction threshold, so the Session runs a lossless switch.

`session_update` lands on the current shard, and the switch finishes at once with zero warning modal.

Model B sees the exact file lines and test output, answers the question, and hands back to Model A.

Model A's earlier turns stay byte-for-byte intact at the shard head, preserving its cached prefix before Model B's turn.

#### Recovering a stranded session without losing context

Suppose a Session on Provider X stops mid-task because Provider X returned a `401` credential error.

The user picks a configured model on Provider Y.

Previously, Provider X could not summarize, so the switch dropped history behind a `[model_switch_from]` path note.

Under `"auto"`, `Session.switchModel` checks estimated tokens against Provider Y's threshold before touching Provider X.

Because the turns fit, `"preserve"` swaps straight to Provider Y and sends zero requests to Provider X.

#### Switching into a tighter local window

Suppose a Session holds 90K tokens and the user picks a local 32K model.

That target's effective compaction threshold is 24,576 tokens.

Under `"auto"`, the Web App sees 90K exceeds 24,576 and opens the compaction confirmation dialog before running `"compact"`.

If an API caller explicitly sends `mode: "preserve"`, the server refuses with `409 context_exceeds_target` before writing anything.

### Web App and CLI experience

In [`packages/web/src/features/chat/`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/web/src/features/chat), picking a target model switches immediately with no modal on zero-turn or `"preserve"` switches.

When `sessionTurns > 0` and `"preserve"` applies, the picker also offers an explicit `"Compact & switch"` secondary action.

The confirmation modal warns about compaction only when `"compact"` will actually run.

In `penguin chat`, `/switch-model <provider> <model_id>` defaults to `"auto"` and accepts `--preserve` or `--compact`.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK surface and budget check

`ModelSwitchOptions` in [`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts#L260-L266) gains an optional `mode`:

```ts
export type ModelSwitchMode = "auto" | "preserve" | "compact";

export interface ModelSwitchOptions {
  provider: string;
  modelId: string;
  mode?: ModelSwitchMode;
  signal?: AbortSignal;
  approve?: ApproveFn;
}
```

`ModelSwitchRefusal` gains `"context_exceeds_target"`, thrown via `ModelSwitchRefusedError` before emitting any event when `"preserve"` exceeds the target budget.

Budget calculation reuses `effectiveMaxContextLength` in [`packages/core/src/llm/context-limits.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/context-limits.ts#L229-L233):

- When `configuredMaxContextLength > 0`, the budget is `min(configuredMaxContextLength, window - compactionReserve(window))`, defaulting unconfigured windows to `DEFAULT_CONTEXT_WINDOW`.

- When `configuredMaxContextLength <= 0` and `resolveContextWindow(targetContextWindow)` is defined, the ceiling is `targetContextWindow - OUTPUT_SAFETY_MARGIN - MIN_OUTPUT_TOKENS`.

  `"preserve"` refuses with `context_exceeds_target` at or above that ceiling, whereas `"auto"` falls back to `"compact"` via `handOverContext`.

  When `resolveContextWindow(targetContextWindow)` is undefined while compaction is disabled, no finite ceiling applies and both modes select `"preserve"`.

- Estimated context tokens equal `lastRequestTotal + approximateMessagesTokens(pendingCarryOver)`, which `GenerativeModel.setHistory` already seeds on resume.

### In-place context swap and stranded-session control flow

A Session that has never run reassembles its initial context on the target and writes nothing to disk.

When `this.sessionTurns === 0` with `fromCompaction` set after a prior compaction, `"auto"` and `"preserve"` swap the target context without compacting again.

During `ensureEntry` with `{ switchTo }` in [`packages/server/src/runtime/session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts#L2022-L2088), `SessionLoader.load` already runs `resumeTrace` and loads full committed `history` from disk even when `entry.stranded` is set.

When `sessionTurns > 0`, `Session.switchModel` resolves `"auto"` or `"preserve"` before checking the outgoing model:

1. `Session.switchModel` validates only `target` via `modelSwitch.validate(target)` and compares estimated tokens against the target budget.

2. When the switch resolves to `"preserve"`, `Session.switchModel` skips `modelSwitch.validate(from)` and never calls the outgoing model.

   Stranded sessions whose history fits the target budget therefore keep full turns and avoid the `[model_switch_from]` note.

3. Only when estimated tokens exceed the target budget under `"auto"`, or when `mode === "compact"`, does `Session.switchModel` check `from`.

   If `from` is unreachable on that `"compact"` path, `switchModel` writes the `[model_switch_from]` hand-off note without calling `from`.

4. On `"preserve"`, [`packages/core/src/engine/context-engine.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/engine/context-engine.ts) retains committed `CompleteModelMessage[]` turns in memory and clears them only on compaction.

5. In [`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts), `assembleContext` pins the open shard's `current.systemPrompt` instead of re-reading `AGENTS.md`, Memory, Skills, or date from disk.

   Pinning `current.systemPrompt` matches `resumeSession` on an open shard and keeps round-trip prompt-cache prefixes valid when returning to Model A.

   `Session` updates its in-memory `meta` fields `provider`, `model_id`, and `model_context_window` without writing a new `session_meta`.

   The opener updates `Environment` `toolConfig`, `vault`, and `visionDescriber`, shares `ToolCallIdAllocator`, and emits `tool_list_ready` if tools changed.

6. `ContextEngine` projects sanitized `CompleteModelMessage[]` records and passes them to `GenerativeModel.setHistory` in [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts#L1183-L1201).

7. `ContextEngine` swaps `this.llm`, keeps `sessionTurns` and `pendingCarryOver` intact, and leaves `pendingTraceRotation` set to `false`.

8. `Session.switchModel` appends and yields `session_update` naming `target.provider` and `target.model_id` on the active Trace shard.

### Zero new AMSP record types and Trace replay

Per [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation) and [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts), this RFC adds zero new AMSP record types or `model_msg` fields.

Since [`#1653`](https://github.com/Prism-Shadow/penguin-harness/pull/1653), `Session.switchModel` already writes `session_update` to the current Trace shard without opening a new shard file eagerly.

During turn-by-turn replay in [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts#L450-L546), `session_update` is an `event_msg` that never resets accumulated `history` or `sessionTurns`.

Once a later `request_begin` lands after `session_update`, `pendingModel` in [`packages/amsp/src/records/context-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/context-state.ts#L62-L72) already returns `undefined`.

Only three small alignments are needed so a shard stays open right after a lossless switch as well:

1. **Closing switches always record a closing compaction pair.** Reachable `"compact"` switches already write `compaction_begin` and completed `compaction_end` before `session_update`.

   In `handOverContext`, compaction-disabled switches emit `mode: "discard"` without `error_code` before `session_update`.

   When `handOverContext` runs because credentials on `from` are missing or invalid, it stamps `error_code: "auth"` on `compaction_end`.

2. **Trailing uncompacted `session_update` records keep `history` open.** In [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts#L581-L605), a trailing `session_update` without `closingCompaction` no longer discards `history` for `[model_switch_from]`.

   Instead, `resumeTrace` updates the active `provider` and `model_id` from each `session_update` while keeping committed `history` and `sessionTurns`.

3. **Trace breakdown, pricing, and fork readers follow suit.** Context breakdown in [`library/trace/src/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/context-breakdown.ts) and [`packages/server/src/services/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/services/context-breakdown.ts) treats only `closingCompaction` as closing the shard.

   In [`library/trace/src/trace-service.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/trace-service.ts), `readPage`, `analyzeRecords`, and `forkSessionTrace` track `session_update` mid-shard for display, pricing, and fork target models.

### In-memory origin model map and cross-provider thinking hygiene

In [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts#L205-L280), `ThinkingPayload` carries readable `thinking: string` and optional `fidelity?: Fidelity` for cryptographic signatures or encrypted reasoning metadata.

`InlineThinkingPayload` carries base64 `data: string`, `mime_type: string`, and optional `fidelity?: Fidelity` for binary or redacted reasoning state.

`TextPayload`, `InlineDataPayload`, and `ToolCallPayload` likewise carry optional `fidelity?: Fidelity` for phase labels and thought signatures.

`GenerativeModel.setHistory` in [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts#L170-L185) accepts only `CompleteModelMessage[]` `model_msg` records; `session_meta` and `session_update` never enter `CompleteModelMessage[]`.

Core also never hardcodes model or vendor names under [`packages/core/src`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core/src).

`resumeTrace` and `ContextEngine` therefore maintain an in-memory-only `WeakMap<AmspRecord, ModelRef>` recording each turn's origin model as turns commit.

Before calling `llm.setHistory`, `ContextEngine` builds a sanitized `CompleteModelMessage[]` projection while leaving the on-disk Trace untouched:

- **Matching origin and target `ModelRef`**: Records pass through unchanged, keeping `thinking`, `inline_thinking`, and `fidelity` intact for [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol).

- **Foreign origin `ModelRef`**: Opaque `fidelity` fields cannot be verified by another model or provider and cause HTTP `400` rejections:

  - On `text`, `tool_call`, and `inline_data` records, projection omits `fidelity` while preserving `text`, `name`, `arguments`, and `tool_call_id`.

  - Foreign `inline_thinking` records hold opaque binary reasoning bytes and are omitted from the projected `CompleteModelMessage[]` list.

  - Foreign `thinking` records drop `fidelity`; non-empty `thinking` text converts to an assistant `text` record wrapped in `<thinking>…</thinking>` tags.

  - Empty foreign `thinking` records are omitted; if an assistant turn becomes empty, projection inserts `"[prior reasoning omitted]"`.

  - Every `tool_call` and `tool_call_output` pair remains matched in original order across every switch.

### Non-vision target projection

When switching losslessly from a vision model to a target with `modelHasVision === false`, prior turns may hold images.

On disk, the Trace shard keeps every `image_url`, `inline_data`, and `tool_call_output.images` payload untouched for later vision switches.

Before `llm.setHistory`, `ContextEngine` folds historical images in memory using the non-mutating pattern in [`packages/core/src/engine/rejected-images.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/engine/rejected-images.ts).

Historical `image_url` and image `inline_data` records map to text notes, and `tool_call_output` strips `images` while keeping `tool_call_id`.

New inputs after the switch use the Session's updated `foldImages` and `Environment` `visionDescriber` as usual.

### Server HTTP API, `SessionManager`, Web App, and CLI

- **HTTP route**: `POST /api/sessions/:sessionId/switch-model` in [`packages/server/src/http/routes/sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts#L1632-L1664) accepts optional `mode?: "auto" | "preserve" | "compact"`, defaulting to `"auto"`.

- **Refusal status**: `ModelSwitchRefusedError` with `"context_exceeds_target"` maps to HTTP `409` with error code `"context_exceeds_target"` and CLI refusal copy in [`packages/server/src/cli/session-runtime.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/session-runtime.messages.ts).

- **`SessionManager.startSwitch`**: In [`packages/server/src/runtime/session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts#L2031-L2154), `"preserve"` broadcasts `session_update`, updates the DB row, clears `entry.stranded`, and avoids publishing `"compacting"` status.

  When `whenIdle: true` queues a switch on `RuntimeEntry.queuedModel`, it stores `mode` and validates the target upfront via `validateSwitchTarget`.

  It then evaluates the context budget once the active run finishes.

- **Web App**: `SwitchContextShape` in [`packages/web/src/features/chat/model-switch.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/model-switch.ts) checks `trailingCompaction` and compares active tokens against the target's `effectiveMaxContextLength`.

  `"empty"`, `"compacted"`, and `"preserve"` post `mode: "auto"` at once with no confirmation dialog, while keeping `"Compact & switch"` available.

  `"compact"` and `"handover"` open the confirmation dialog only when compaction or hand-off will actually run.

- **CLI**: [`packages/cli/src/switch-model-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/switch-model-command.ts) parses `--preserve` and `--compact`, and [`packages/server/src/cli/commands/chat.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/commands/chat.messages.ts) plus [`packages/server/src/cli/commands/run.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/commands/run.messages.ts) update help text.

## Invariants
[invariants]: #invariants

### Prior records stay immutable across lossless switches

> However many [lossless switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) occur inside an open context, every previously recorded [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) turn on the Trace shard stays byte-for-byte unchanged.

Adapting history for a target model happens only inside [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation), never by rewriting or stripping records on disk.

Opening metadata and model-update events establish the [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) while tool outputs, images, and signatures stay untouched.

Mutating Trace lines on switch would break auditability and erase native signatures and images needed when switching back.

### Replay matches live context across model updates

> Whether a session continues in memory or resumes from its Trace shard after a restart, an uncompacted [lossless switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) yields the same active model, committed history, and [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation).

Context closure belongs solely to a completed compaction span, whereas an uncompacted model update advances the model in place.

Live execution and recovery replay both track each turn's origin model and project the open shard onto the latest model.

Without this equivalence, restarting the server after a lossless switch would silently discard history the live session still held.

### Foreign provider signatures never cross model boundaries

> Whenever [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) prepares history for a target model, opaque fidelity data from turns with a different [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) is never sent verbatim to the target provider.

Cryptographic thinking signatures, binary reasoning payloads, and vendor phase markers are valid only for the model reference that created them.

Wire projection strips foreign fidelity data and converts readable foreign reasoning to plain text while preserving tool-call pairs.

Sending one provider's opaque signature to another triggers deterministic validation errors on the very first post-switch turn.

## Drawbacks
[drawbacks]: #drawbacks

A single Trace shard can now hold turns from multiple models across lossless switches.

Shard readers that previously checked `session_meta` once must track `session_update` records when attributing mid-shard turns.

Switching from Model A to Model B still writes a cold prompt cache on Model B's first turn.

Returning to Model A reuses Model A's cached prefix only up to the turn before Model B spoke.

Pre-switch budget checks rely on the outgoing model's `token_usage` and character heuristics rather than a target tokenizer.

In practice, `compactionReserve` sets aside 8,192 to 32,768 tokens and absorbs normal tokenizer differences safely.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Three explicit modes with `"auto"` as the default

Defaulting to `"auto"` removes extra summarization latency, cost, and context loss while protecting smaller target windows from overflow.

Keeping `"compact"` lets users summarize bloated transcripts intentionally.

Exposing `"preserve"` gives SDK and API callers a strict fail-fast error via `409 context_exceeds_target` instead of silent compaction.

### Keeping `"preserve"` in the same Trace shard vs rotating shards

[Issue #1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962) discussed either keeping one open shard or rotating shards and copying or multi-shard-replaying prior turns.

Copying turns into a new shard duplicates JSONL lines on disk, pollutes search, and breaks message identity.

Multi-shard replay breaks the rule in [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts) and [`library/trace/src/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/context-breakdown.ts) that one open shard holds the active context.

Keeping `"preserve"` in the current shard preserves that one-shard rule with zero duplicated records.

### Reusing `session_update` vs adding a new AMSP record

Adding a new switch event or stamping model fields onto every `model_msg` violates [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation).

Closing switches write `compaction_end` before `session_update`, while `"preserve"` writes `session_update` alone, so existing records suffice.

### Impact of not doing this

Every mid-task switch continues wiping exact code context, billing extra summarization tokens, breaking caches, and stranding expired-key sessions.

## Prior art
[prior-art]: #prior-art

[pi-mono](https://github.com/badlogic/pi-mono) supports in-session switching across Anthropic, OpenAI, and Gemini over one unified message list.

It replays thinking signatures verbatim to the same model, converts foreign thinking into `<thinking>` text, and preserves tool pairs.

[Codex CLI](https://github.com/openai/codex) and [OpenCode](https://github.com/sst/opencode) likewise switch models in place over live history and compact only near window limits.

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) separates portable `UniMessage` items from opaque `fidelity` maps, providing a clean projection boundary for [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts).

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Legacy shards ending with an uncompacted `session_update`**: Pre-PRFC-0043 `handOverContext` on unreachable models left a trailing `session_update` without `compaction_end` before the next run.

  Under the new rule, resuming such a shard replays its intact turns directly onto the target model when they fit.

  Implementation review will confirm whether direct replay is preferred for those existing shards on disk.

- **Same-provider family signatures**: Core checks exact `provider` and `model_id` equality to keep [`packages/core/src`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core/src) free of vendor rules.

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
