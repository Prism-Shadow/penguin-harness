# PRFC-0043 Session Model Switching

[中文版](PRFC-0043-lossless-model-switch.zh.md)

- Feature Name: `session-model-switching`
- Start Date: 2026-11-30
- Category: Harness / Agent
- Related: [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0040](./PRFC-0040-model-thinking-capabilities.md) "Model Thinking Capabilities", [PRFC-0045](./PRFC-0045-model-compaction-threshold.md) "Session Compaction Threshold"

## Summary
[summary]: #summary

This RFC specifies how PenguinHarness changes models across a conversation through two distinct surfaces: **in-session model switching** and **cross-session model handoff (`/model`)**.

Cross-session handoff (`/model`) leaves an ordinary source Session and its Trace untouched, opening a continuation Session under the same Agent and Workspace (or renewing an organization employee's active desk onto the new model) whose first prompt begins with a `[model_switch_from]` source block referencing the prior Session and, when available, its latest Trace file.

In-session model switching (`Session.switchModel`, `POST /api/sessions/:sessionId/switch-model`, CLI `/switch-model`, and the Web App toolbar picker) keeps the same Session ID, locked Workspace, and Trace shard lineage while following a best-effort transition ladder governed by `mode` (`"auto"`, `"preserve"`, or `"compact"`, defaulting to `"auto"`).

Across every Session state, the ladder picks the lowest-latency, least-lossy transition available: zero-call updates before any turn completes, canonical-history preservation inside the open shard (`"preserve"`) with in-memory cross-provider wire projection when the target client accepts projected history and estimated tokens fit below the target's [Session Compaction Threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation), prefix-preserving summarization on the outgoing model (`"compact"`) with lazy shard rotation when over budget, and automatic `[model_switch_from]` handoff whenever outgoing summarization is unreachable or fails.

Committed [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) records on disk stay byte-for-byte immutable, no new AMSP record types are added, and Session recovery reconstructs post-switch state from the latest Trace shard (with optional sidecar origin metadata for native signature verification).

## Motivation
[motivation]: #motivation

### Session model switching lacked a complete specification

Users change models during agent work for several distinct reasons:

- Exploring files and running tests on a fast model, consulting a stronger reasoning model for one hard design question, and switching back to edit.

- Moving a long conversation onto a smaller local model, or intentionally compacting bloated context while changing models.

- Rescuing an active Session after its current provider returns `401`, runs out of quota, goes offline, or is removed from `.project_config.toml`.

- Branching into a fresh conversation on another model via `/model` while keeping the original Session untouched as a reference point.

Previously, no RFC specified Session Model Switching as a whole: neither the boundary between in-session switching and `/model` cross-session handoff, nor how the harness degrades across pre-run states, over-budget targets, stopped compactions, unreachable providers, and process restarts.

### Mandatory compaction erases code context, adds latency, and breaks caches

When every in-session switch after a completed turn forces context compaction, switching replaces raw tool outputs with a prose summary.

Exact line numbers, file diffs, and stack traces disappear mid-task, forcing the next model to read the same files again.

The user also waits and pays for a full summarization round trip even when only 15K tokens of a 200K context window are in use.

On a round-trip switch from Model A to Model B and back to Model A, replacing earlier turns with a summary invalidates Model A's cached prompt prefix from before the switch.

### Provider failures must neither strand a Session nor drop fitting history

When a Session's current model loses its API key, leaves Project configuration, or fails during compaction, refusing the switch would trap the user's conversation and Workspace state on a broken model.

Conversely, falling straight to a file-path handoff whenever the outgoing model cannot summarize discards all prior committed turns from active memory even when those turns already fit the target model's context window and require zero calls to the broken outgoing model.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Two switching surfaces

PenguinHarness provides two ways to change models, and each serves a different workflow:

- **In-session model switching** (Web App conversation toolbar picker, CLI `/switch-model`, `POST /api/sessions/:sessionId/switch-model`, and SDK `Session.switchModel`) changes the model inside the same Session.

  The Session keeps its `session_id`, locked Workspace, cumulative token and cost totals, session-scoped terminals and background processes, and continuous Trace shard sequence (`<session_id>_001.jsonl`, `_002.jsonl`, …).

- **Cross-session model handoff (`/model` in the Web App)** continues the conversation on another model in a new Session while leaving an ordinary source Session and its Trace untouched.

  Selecting `/model` stages a model chip in the composer (saved with the draft and cancellable before send; if a Task or compaction is running on the source Session, handoff waits until the Session is idle so its Trace is settled).

  Sending creates a new Session on the same host machine under the same Agent, Workspace, approval mode, and sandbox settings (or, when invoked on an organization employee's current desk Session, updates that employee's configured model and renews the desk onto the new Session).

  The first Task begins with a `[model_switch_from]` source block naming the source Session ID (plus its title when available, and its latest host Trace file path when one exists and resolves), the Workspace, and the previous model pair, followed by the user's prompt and attachments (or `"Continue this conversation on the new model"` when the composer is empty); prior turns are not injected into the new LLM context, and the model reads the source JSONL Trace file on demand when a path is recorded.

### Core concepts of in-session switching

- **Switch mode**: The policy governing active context during an in-session switch: `"auto"` (default), `"preserve"`, or `"compact"`.

- **Lossless switch**: The `"preserve"` path, which appends `session_update` inside the open Trace shard and retains every canonical committed turn on disk and in engine memory without calling the outgoing model or rotating shard files, adapting wire-level history in memory for the target client.

- **Compacting switch**: The `"compact"` path, which closes the open context via outgoing summarization (or `[model_switch_from]` handoff when no summary can be produced), appends `session_update` to the closing shard, and opens the next shard lazily on the next Task.

- **Origin model per turn**: Each committed Request span's origin model identity (`provider`, `model_id`, and resolved protocol connection and prefix), tracked across `session_meta` and `session_update` records.

- **Wire projection**: The non-mutating in-memory conversion that adapts canonical committed history and pending carry-over inputs for the target model client while keeping on-disk Trace records untouched.

### The best-effort UX ladder for in-session switching

Across every Session state, PenguinHarness walks a four-rung transition ladder so the user gets the fastest, highest-fidelity switch that fits the target model and never gets stranded on a broken outgoing model:

#### 1. Pre-run and zero-completed-turn switches (zero LLM calls, zero empty shards)

- **Never-ran Session**: When no Trace file exists yet, switching reassembles the initial context on the target model with zero LLM calls and zero Trace writes (updating only the host's Session metadata when hosted); composer draft text and pending attachments remain intact.

- **Zero-completed-turn or freshly compacted Session**: When an open context has zero completed turns (including when its first turn failed or was stopped) or a prior compaction just closed the shard and holds a pending summary, there is nothing new to summarize.

  The switch sends zero LLM requests, writes no extra compaction pair, appends `session_update` to the current shard while deferring any new shard file until the next user message arrives (so consecutive switches `A -> B -> C` or idle switches never leave empty shard files), and carries forward any held summary plus unanswered user input.

#### 2. In-budget lossless in-shard switch (`"preserve"`, automatic under `"auto"`)

When an open shard holds committed turns or pending carry-over, `"auto"` and `"preserve"` validate the target model, check whether the target client can seed the projected history, and compare estimated context tokens against the target's [Session Compaction Threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) **before touching the outgoing model**:

- When the target client accepts the projected history and estimated tokens fit below the target budget, the Session appends `session_update` inside the open Trace shard without rotating files or mutating earlier records, projects foreign reasoning, signatures, tool-call IDs, and unsupported media in memory, updates `# Environment` model identity, and reconciles thinking settings for the target model ([PRFC-0040](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation)).

- Because the outgoing model is never called, a Session whose outgoing model returned `401`, went offline, or was removed from `.project_config.toml` switches onto a working model with zero outgoing requests and zero canonical history loss.

- When callers explicitly pass `mode: "preserve"` and estimated tokens meet or exceed the target budget or the target client cannot accept the projected history, the switch refuses upfront (`context_exceeds_target` or `unsupported_preserve`) before mutating Session state rather than compacting unannounced.

#### 3. Over-budget outgoing summarization (`"compact"`, automatic fallback under `"auto"`)

When estimated tokens meet or exceed the target budget, or projected history seeding is unavailable under `"auto"`, or the caller requests `mode: "compact"`:

- Provided summarization is active and the outgoing model is reachable, the Session summarizes active history on the **outgoing model** — always in `summarize` mode even when the Agent's `compaction.mode` is `"discard"` (except when `"auto"` fell back with context-size compaction disabled and `compaction.mode` set to `"discard"`, which skips summarization and hands over directly) — using an ordinary compaction turn that keeps the outgoing model, system prompt, tool definitions, and active thinking level unchanged so the outgoing provider's prompt prefix remains eligible for cache reuse.

- Session model metadata and `session_update` are deferred until summarization and target context assembly succeed: **if the user stops an in-flight summarization (or opening the target context fails), no `session_update` is written and the Session stays on its original model without rotating shards** (any compaction tool round that already completed before a user stop remains part of that outgoing context's history).

- When summarization and target opening finish, `session_update` naming the target appends to the closing shard, and the target model's shard opens lazily on the next Task headed by the target `session_meta`, any MCP connect pair, `tool_list_ready`, the `[context_summary]` block, and the user's message.

#### 4. Unreachable outgoing model or failed summarization fallback (`[model_switch_from]` handoff)

When a `"compact"` switch is required and no summary can be produced — either because the outgoing model is unavailable (removed from `.project_config.toml` or missing credentials, in which case it is sent zero requests), summarization is unconfigured or disabled, or compaction ends in any non-stopped failure (provider outage, network error, timeout, exhausted rate-limit retries, rejected key, or context overflow):

- Provided the target context opens cleanly, PenguinHarness never leaves the Session stranded on the broken outgoing model. It closes the old shard with a `summarize` compaction pair recording the error cause followed by `session_update`, and places a `[model_switch_from]` handoff block in the new context's summary slot naming this Session ID, the Workspace, the previous model pair, and (when backed by a Trace file) the absolute path of the closed Trace shard so the target model can inspect the JSONL Trace on demand, while carrying pending user text forward.

- Even if a Session's model became unavailable while the server was stopped, the server resumes or rebuilds that Session specifically to switch it onto a working model, honoring the requested `mode`.

### Web App and CLI experience

In the Web App toolbar picker:

- Selecting a target model on a zero-turn Session, right after compaction, or when estimated tokens fit below the target budget sends `mode: "preserve"` immediately without a compaction confirmation dialog; if concurrent context growth or target client limits return `409 context_exceeds_target` or `409 unsupported_preserve`, the picker prompts for user confirmation before running `"compact"`.

- When committed turns exist and `"preserve"` applies, the picker also provides an explicit secondary action to compact and switch (`mode: "compact"`).

- Confirmation dialogs warn about compaction only when `"compact"` will run on a reachable outgoing model (stopping an in-flight summarization keeps the current model); when the outgoing model is already unavailable and `"compact"` applies, the confirmation explains plainly that nothing is summarized and the target model receives the Trace handoff instead.

In `penguin chat`, `/switch-model <provider> <model_id>` defaults to `"auto"` and accepts mutually exclusive `--preserve` or `--compact`.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Switching surfaces, target validation, and refusal contract

In-session switching (`Session.switchModel`) runs at an idle Task boundary (or queues behind an active run when `whenIdle: true` is passed on the server) and preserves `session_id` and `workspace`.

Cross-session handoff (`/model`) creates an independent Session on the source Session's host machine inheriting the Agent, `workspace`, approval mode, and sandbox configuration (or, on an organization employee's current desk Session, updates the employee's model and renews the desk Session), sending a `[model_switch_from]` block as the first part of the initial Task input followed by the user's text and attachments (omitting the Trace path line when the source has no Trace file or path lookup fails); replay distinguishes the two because `/model` names a different source `session_id`, whereas an in-place switch's `[model_switch_from]` fallback names the shard's own `session_id` in the opening summary slot.

Before touching the outgoing model, writing to Trace, or mutating Session state, `switchModel` validates its options and target:

1. Switching a non-stranded Session to its already-active `(provider, model_id)` returns `"completed"` immediately as a no-op.

2. Unknown `mode` values fail validation (`HTTP 400` on the server).

3. Target `(provider, model_id)` is resolved against `.project_config.toml` and checked for client constructibility; missing entries throw `ModelSwitchRefusedError("model_not_configured")` and missing credentials or unswitchable Sessions throw `ModelSwitchRefusedError("model_unavailable")`.

   Explicit SDK credential overrides (`apiKey` or `baseUrl`) passed at Session creation bind exclusively to the creation model entry; switching to any other model uses that target entry's own configured credentials so one provider's key is never sent to another.

4. On an open context holding committed history or pending carry-over, explicit `mode: "preserve"` throws `ModelSwitchRefusedError("unsupported_preserve")` when the target client lacks history-seeding support or its wire serializer rejects the projected payload, and throws `ModelSwitchRefusedError("context_exceeds_target")` when estimated target tokens meet or exceed the target budget (pre-run and freshly closed zero-turn contexts deliver carry-over on the next request without calling a history setter, checking only the target budget).

### Target context budget and mode resolution

On an open shard holding committed history or pending carry-over under `"auto"` or `"preserve"`, mode resolution verifies target history-seeding and projected-payload validity first (even when no finite token ceiling applies: unsupported seeding or rejected projection refuses `"preserve"` with `unsupported_preserve` and falls back to `"compact"` under `"auto"`) and then compares estimated tokens against the target budget:

- When context-size compaction is enabled, the budget equals the effective compaction threshold resolved for the target model under [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) (the target's automatic threshold accounting for window and tiered-pricing reserves, or the Agent's manual `max_context_length` capped at the target window minus its reserve), matching what turn-checkpoint compaction reads after the switch.

- When context-size compaction is disabled (`max_context_length <= 0`) and the target declares a usable context window, the ceiling is that window minus the output safety margin and minimum output token floor.

  At or above that ceiling, `"preserve"` refuses with `context_exceeds_target`, whereas `"auto"` falls back to `"compact"` (summarizing when compaction is configured, `compaction.mode` is not `"discard"`, and the outgoing model is reachable; otherwise handing over via `[model_switch_from]` without calling the outgoing model).

  When context-size compaction is disabled and the target declares no usable context window, no finite token ceiling applies and seeding-capable targets select `"preserve"`.

- Estimated target context tokens take the larger of the latest reported request token count (when positive; a zero reading leaves the heuristic to stand alone) and the approximate token count of the target's system prompt, serialized tool definitions, projected committed history, any held opening summary, and projected carry-over messages — preventing under-estimation when returning to a model whose native media or reasoning were folded on an intermediate turn, and accounting for pending inputs even when zero turns have committed.

### Pre-run and zero-completed-turn transitions

1. **Never-ran Session (no Trace shard written)**: `switchModel` reassembles the initial context on the target model and writes nothing to Trace.

   Under `"auto"` and `"preserve"`, any pre-queued carry-over input is projected for the target and checked against the target budget (refusing with `context_exceeds_target` on `"preserve"` or filtering carry-over to text on `"auto"` when estimated tokens meet or exceed the budget); under `"compact"`, carry-over filters to text.

2. **Freshly compacted context (zero completed turns, lazy shard rotation armed)**: A completed compaction has already written `compaction_end` to the current shard and holds an opening summary (in `summarize` mode) while deferring creation of the next shard file.

   Switching sends zero LLM requests and writes no second compaction pair; it stages the next context on the target model and checks the held summary plus projected carry-over against the target budget: when estimated tokens fit strictly below the budget, `"auto"` and `"preserve"` retain projected carry-over (including pending images on vision-capable targets); when estimated tokens meet or exceed the budget, `"preserve"` throws `context_exceeds_target`, whereas `"auto"` keeps the held summary and filters extra carry-over to text.

   `switchModel` keeps lazy shard rotation and the held summary armed and appends `session_update` naming the target to the closed shard, so consecutive switches before typing (`A -> B -> C`) or idle switches never create empty stub shard files.

3. **Open shard with zero completed turns (first request aborted or failed)**: Because zero turns have completed, no committed assistant turn exists to summarize, so zero LLM requests and zero compaction pairs are emitted.

   Under `"preserve"` (or `"auto"` when history seeding is supported and pending carry-over fits below the target budget), `switchModel` updates the open shard in place by appending `session_update` (and `tool_list_ready` if tool schemas changed) and keeps projected carry-over (including any opening summary and pending user inputs) in memory on the same open shard.

   Under `"compact"` (or fallback), `switchModel` replaces the open context without writing a compaction pair, appends `session_update` to the current shard, arms lazy shard opening in memory, re-queues any opening `[context_summary]` or `[model_switch_from]` block for the head of the next shard when a subsequent prompt opens it in-process, and carries unanswered user text forward in memory without duplicating that text onto the new shard (whereas if the process restarts before any turn completes, replay resumes on the target model inside the existing zero-turn shard with the opening block and unanswered input intact).

### Lossless in-shard switch, wire projection, and thinking resolution

When loading a Session for a switch, Trace recovery loads full committed history even if the Session was marked stranded.

When the open shard holds committed turns or pending carry-over and `mode` is `"preserve"` or `"auto"`, `switchModel` stages the target context before touching the outgoing model:

1. **Upfront target check without outgoing calls**: If `"preserve"` is selected, `switchModel` skips outgoing-model validation and never calls the outgoing model, rescuing stranded Sessions (`401`, offline, or removed from config) with full canonical history intact.

2. **Canonical history and origin-span tracking**: Live execution and Trace replay retain canonical committed `model_msg` records alongside an origin-span table (`provider`, `model_id`, resolved protocol connection, system prompt, and serialized toolset) indexed across `session_meta` and mid-shard `session_update` records, accompanied on disk by a lightweight per-Session sidecar origin record for connection and toolset verification on resume.

   Canonical records clear only on context-closing compaction, so multi-hop switches (`A -> B -> A`) always project from intact canonical turns rather than from a stripped intermediate view.

3. **Scoped `# Environment` prompt update**: Context assembly keeps the open shard's frozen system-prompt snapshot (`AGENTS.md`, Memory, Skills, and `{{DATE}}`) and updates only the `Provider` and `Model ID` lines under `# Environment`, giving Model B accurate runtime identity while restoring Model A's exact system-prompt bytes on return.

4. **Vendor-neutral cross-provider wire projection**: Only `model_msg` records enter the LLM client history boundary (`session_meta` and `session_update` never enter it), and wire projection and switch orchestration contain zero hardcoded model or vendor names. Before seeding the target client, wire projection builds a non-mutating view over canonical committed history and pending carry-over:

   - **Matching origin and target with compatible recorded prefixes**: When a turn's origin `(provider, model_id)` and verified protocol connection match the target, and neither the system prompt nor the serialized toolset is known to have diverged (checked whenever both origin and target values are recorded), native `thinking`, `inline_thinking`, and `fidelity` pass through verbatim; when the connection is unverified or recorded prompt/toolset prefixes diverge, opaque signatures and reasoning strip cleanly.

   - **Foreign origin span**: Foreign `thinking` and `inline_thinking` records are omitted (and uncommitted partial thinking inside foreign `[turn_aborted]` / `[turn_retried]` carry-over blocks is stripped structurally while preserving user text); committed `text`, `tool_call`, and supported `inline_data` retain their content with foreign `fidelity` stripped; if omitting foreign items leaves an assistant turn with zero serializable items, projection synthesizes a minimal non-empty assistant `text` placeholder so role alternation and tool grammars stay valid.

   - **Deterministic `tool_call_id` normalization**: Every `tool_call` and `tool_call_output` pair across committed history and pending carry-over passes through one deterministic, collision-free injective mapping: on ID-paired targets, matching-origin turns strip `#n` disambiguation suffixes and keep unused non-empty native IDs (remapping on collision), while foreign-origin turns additionally normalize IDs outside portable `[a-zA-Z0-9_-]{1,64}` syntax into distinct valid identifiers — reserving both raw and mapped IDs against future turns — and name-paired targets restore function-name pairing, leaving on-disk Trace IDs untouched.

   - **Independent vision and inline-data media projection**: Image capability (`image_url` and `tool_call_output.images`) and historical `inline_data` capability are checked independently against the target model and protocol client: a vision-capable target without `inline_data` support still receives `image_url` and `tool_call_output.images` verbatim while folding `inline_data` to deterministic text notes, whereas a non-vision target folds `image_url` and `tool_call_output.images` to text notes in memory (appending a note if `tool_call_output.output` would otherwise be empty) while keeping mapped `tool_call_id`s and leaving on-disk Trace media intact for later switches back.

5. **Durable commit before live mutation**: After seeding and validating the projected context on the staged target client in memory, `switchModel` writes `session_meta` (if unwritten), any target connect records, `tool_list_ready` (when tool schemas changed), and `session_update` to the active Trace shard before atomically committing the active LLM client, environment, Session model metadata, and target thinking configuration ([PRFC-0040](./PRFC-0040-model-thinking-capabilities.md#reference-level-explanation)), keeping the turn counter intact.

### Compacting switch, outgoing summarization, and Trace handoff

When `mode` is `"compact"` or `"auto"` falls back to `"compact"` on a context with completed turns:

1. **Outgoing reachability check**: `switchModel` validates whether the outgoing model is still configured and constructible.

2. **Prefix-preserving outgoing summarization**: When the outgoing model is reachable and summarization is active, the engine runs an ordinary `manual` compaction forced to `summarize` mode (even when the Agent's `compaction.mode` is `"discard"`) on the active outgoing LLM client.

   Because the request reuses the outgoing model, system prompt, tool definitions, and active thinking level with one appended user prompt, it keeps the outgoing provider's prompt prefix eligible for cache reuse with zero target-model prompt pollution, and compaction usage bills to the outgoing model.

3. **Deferred mutation, cancellation boundary, and target-open failure**: While context bootstrap or outgoing summarization awaits completion, Session model metadata and Trace model state remain on the outgoing model.

   If `signal` aborts while bootstrap or outgoing summarization is awaiting completion, compaction stops without rotating shards or writing `session_update` and keeps the Session on its original model (any compaction tool round that already completed before the stop stays committed in that context's history alongside its pending tool results; by contrast, an unreachable-model handoff issues no remote request and rotates synchronously once started); likewise, if opening the target context fails (`fatal`), the switch terminates `fatal` on the outgoing model without writing `session_update`.

4. **Unreachable outgoing model or failed summarization (`[model_switch_from]` fallback)**:

   - When the outgoing model fails validation (`model_not_configured` or `model_unavailable`) or compaction is unconfigured (or disabled under `"auto"` fallback with `max_context_length <= 0` and `mode: "discard"`), the outgoing model receives zero requests; once the target context opens, the engine writes a closing `manual` `summarize` compaction pair stamped with `error_code: "unavailable"` and rotates in memory using `[model_switch_from]` as the opening message.

   - When an attempted outgoing summarization ends in any non-stopped failure (provider down, timeout/network error, exhausted rate-limit retries, rejected key, or context overflow) and the target context opens cleanly, its closing `summarize` `compaction_end` records that failure's `error_code` and adopts the `[model_switch_from]` block at its handoff rung.

   - The `[model_switch_from]` block names this Session's `session_id`, the Workspace, the previous `(provider, model_id)` pair, and (when the Session is backed by a Trace file) the absolute host path of the closed Trace shard so the target model can read the JSONL Trace (and earlier shards) on demand; pending carry-over filters to user text with uncommitted partial thinking stripped.

5. **Closing `session_update` and lazy shard opening**: Once summarization or handoff adopts the opened target context in memory, `switchModel` appends `session_update` naming the target `(provider, model_id)` to the closing shard via the Session's best-effort record writer (yielding `[model_switch_from]` right after `session_update` when handoff opened the new context), reconciles thinking settings for the target context ([PRFC-0040](./PRFC-0040-model-thinking-capabilities.md#reference-level-explanation)), and opens no new shard file yet.

   When the next Task runs, its `task_begin` appends behind `session_update` on the closed shard, and the new context's first write lazily opens the next shard headed by the target's `session_meta`, connect pair (if any), `tool_list_ready`, `[context_summary]` (or `[model_switch_from]`), and the user's input.

### Zero new AMSP record types and crash and resume recovery

Persisted Trace files and `/api/amsp/v1` streams add zero new [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) record types or `model_msg` fields.

`resumeSession` reconstructs Session state from the highest-index Trace shard (consulting the optional sidecar origin record when present for signature verification and modern-shard identification, and falling back to conservative signature stripping if absent):

1. **Crash before `session_update` is written**:

   - If the process exited mid-compaction (`compaction_begin` without `compaction_end`), resume closes the dangling span with a `retryable` `compaction_end` before new records land and restores the committed context on the **outgoing model**.

   - If outgoing compaction wrote a completed `compaction_end` (`summarize`) and the process exited before `session_update` was appended, only the switch is lost; the Session resumes on the **outgoing model** with `[context_summary]` pending when `compaction_end` completed without error, or with the rebuilt compaction handoff note pending when `compaction_end` recorded an error.

2. **Crash after `session_update` with no subsequent `request_begin`**:

   - **With a preceding closing `compaction_end`**: The shard's context is treated as closed and the next context opens on the target named by the final `session_update` (when consecutive switches wrote multiple `session_update` records, the last one wins).

     Replay rebuilds `[context_summary]` when `compaction_end` completed without error; rebuilds `[model_switch_from]` (naming the outgoing model active right before the closing compaction and preserving pre- and post-switch user text) when `compaction_end` carries `error_code: "unavailable"` followed by `session_update`; rebuilds the configurable compaction handoff note from the shard (folding pre-compaction context according to the handoff template and carrying raw user input recorded after `compaction_end`) when an attempted outgoing summarization ended with a remote error (`"auth"`, `"rate_limited"`, etc.) before `session_update`; and opens without a summary (retaining any user input recorded after `compaction_end`) after explicit `mode: "discard"` compaction.

   - **Without a closing `compaction_end` (lossless or zero-turn switch)**: Replay keeps the shard open, advances the active `(provider, model_id)` across all `session_update` records to the final target, projects canonical committed history with per-span origins, and restores any opening `[context_summary]` or in-place `[model_switch_from]` block plus unanswered user input and pairing backfill.

     Once a rotated shard has opened on disk and written its summary behind `session_meta`, another switch or restart before its first turn completes recognizes that opening summary and carries it forward without duplication (noting that an abnormal exit in the narrow window after writing the new shard's `session_meta` and before writing the opening summary leaves the new shard open on the target model without reconstructing the predecessor shard's summary).

3. **Crash after post-switch requests on an open shard**: Replay tracks `session_meta` and every mid-shard `session_update` in order, attributes each committed `request_begin` to `request_end("completed")` span to its active origin model, drops any uncommitted tail request while reclaiming its non-compaction user input and pairing backfill, and resumes on the latest `session_update` model.

4. **Legacy pre-PRFC-0043 shards and downstream Trace readers**: A pre-PRFC-0043 shard ending with a trailing uncompacted `session_update` after committed turns (with neither a sidecar origin record nor an earlier mid-shard `session_update` followed by `request_begin`) replays losslessly in place when projected turns fit below the target's usable context ceiling and falls back to `[model_switch_from]` closure when they meet or exceed it.

   Context breakdown, Trace pagination, per-attempt cost attribution, and Session fork readers likewise track `session_meta` and `session_update` along the shard timeline, degrading gracefully when a historical model entry has left configuration.

### HTTP API, server runtime, and offline stranded recovery

- **SDK vs HTTP response contract**: Direct SDK callers receive `ModelSwitchRefusedError` when advancing `Session.switchModel`. On `POST /api/sessions/:sessionId/switch-model` (`{ provider, modelId, mode?: "auto" | "preserve" | "compact", whenIdle?: boolean }`, defaulting `mode` to `"auto"`), synchronous `ModelSwitchRefusedError` reasons (`model_not_configured`, `model_unavailable`, `context_exceeds_target`, `unsupported_preserve`) and inline `"preserve"` aborts (`switch_aborted`) return HTTP `409` without flickering Session status to `"compacting"`.

- **Inline `200` vs streamed/queued `202`**: Zero-turn switches, `"preserve"` switches, same-model no-ops, and `whenIdle: true` calls that arrive when the Session is already idle and complete inline return HTTP `200` with `{ session }` without publishing `"compacting"` status.

  Compacting switches that enter the stream path (including pre-compaction aborts under `"auto"` or `"compact"`, which stream the abort event and settle back to `"idle"`) and `whenIdle: true` requests queued behind a busy Session return HTTP `202` with `{ sessionId }` (adding `queued: true` when queued).

- **Offline stranded Session recovery**: When a cold Session's persisted model became unconfigured or lost credentials while the server was down (so ordinary Session load would refuse it), the server loads or rebuilds the Session solely for the switch: a cold Session with no Trace file rebuilds directly on the target (`HTTP 200` with `{ session }`), while a Session with a Trace honors `mode` (`"preserve"` retains canonical history when within budget or refuses with `409` if over budget; `"compact"` hands over via `[model_switch_from]`; `"auto"` picks `"preserve"` when fitting and `[model_switch_from]` otherwise), clearing the stranded state once moved and evicting the temporary stranded runtime if the switch refuses, aborts, or fails without moving.

- **`whenIdle` queueing and deferred budget check**: When `whenIdle: true` queues behind an active run, the server validates `mode` and the target model upfront; the first queued switch sits behind follow-up prompts already queued ahead of it, and a replacement `whenIdle: true` switch updates the target and `mode` in place at that same queue position (so follow-up prompts queued after the first switch selection run on the replacement model).

  Once its turn in the queue arrives at idle, the server evaluates the context budget; if a queued `"preserve"` switch then meets or exceeds the target budget (or fails history seeding), it aborts cleanly without compacting, publishes a deferred refusal notification on the Session channel, and keeps the Session on its current model.

## Invariants
[invariants]: #invariants

### Switch failures and cancellations never strand or corrupt the session

> However an outgoing model fails or a user cancels an awaiting [compacting switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation), an [in-session model switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) either keeps the Session on its prior model before rotation commits or completes onto an opened target context with recoverable history.

Target refusals, target context-assembly failures, and user cancellations received while bootstrap or outgoing summarization awaits completion never emit a model-update event or rotate shards, leaving the Session on its prior model.

Conversely, once the target context opens and rotation proceeds, an unreachable outgoing model or a failed summarization never traps the Session on the outgoing model; the Session preserves its canonical turns under [lossless switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) or hands over its Session and Trace context onto the target model under [compacting switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation).

Breaking either half would split live Session state from its context boundary or strand users inside Sessions whose outgoing provider expired or went down.

### Prior records stay immutable across switches

> However many [in-session model switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) or [cross-session model handoffs](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) occur, every previously recorded [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) turn on disk stays byte-for-byte unchanged.

Cross-session handoff leaves an ordinary source Session and its Trace untouched, compacting switches close the current shard in place and open the next shard lazily, and [lossless switches](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) adapt history solely inside [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) in memory.

Opening metadata and model-update events establish the [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) while tool outputs, tool-call identifiers, media payloads, and provider signatures remain untouched on disk.

Rewriting or stripping persisted Trace lines during a switch would break auditability and erase native signatures and embedded media needed when switching back.

### Replay matches live context across lossless switches

> Whether a Session continues in memory or resumes from its Trace after a restart, a durably recorded [lossless switch](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) yields the same active model, canonical committed history, and [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation).

On an open shard, a durably written uncompacted model-update event advances the active model in place without closing the shard, while a completed compaction span closes the shard for the next context.

Live execution and Trace replay apply the same origin-span tracking over canonical committed turns across single lossless switches, consecutive switches before the next prompt, and post-switch turns.

Without this equivalence, restarting the server after a lossless switch would revert to the shard-header model or silently discard committed turns the live Session still held.

### Foreign model signatures never cross model boundaries

> Whenever [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) prepares history for a target model, opaque fidelity data and reasoning records whose [origin model per turn](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) or recorded prefix compatibility does not match the target are never sent verbatim to the target provider.

Cryptographic thinking signatures, binary or encrypted reasoning payloads, and vendor phase markers are valid only for the model connection and prefix conditions that produced them.

Wire projection omits foreign reasoning records, strips foreign or diverged-prefix fidelity metadata, and maps colliding or foreign-incompatible tool-call identifiers injectively across committed history and pending carry-over while keeping assistant text and one-to-one tool-call pairing valid.

Forwarding foreign signatures or colliding call identifiers across model boundaries causes deterministic serializer or upstream validation rejections.

## Drawbacks
[drawbacks]: #drawbacks

A single open Trace shard can hold turns from multiple models across lossless switches, so shard readers (resume, pagination, cost breakdown, and fork) must track `session_update` records along the shard rather than reading `session_meta` once.

Switching losslessly from Model A to Model B typically writes a cold prompt cache on Model B's first turn (unless Model B already holds a matching cached prefix), and returning to Model A can reuse Model A's cached prefix only up to the turn before Model B spoke when tools, thinking settings, and provider cache retention permit.

Pre-switch budget checks rely on reported usage and character/media heuristics rather than a target-specific tokenizer, absorbed in normal use by the compaction reserve.

Rotating switches (`"compact"`) carry bounded best-effort replay trade-offs across shard boundaries: unanswered user text carried in memory across a rotation stays persisted in the closed shard rather than being duplicated onto the new shard; a restart after a failed remote outgoing summary and before the next prompt opens the new shard rebuilds the configurable compaction handoff note rather than the in-memory `[model_switch_from]` block and pre-switch text carry-over; a Trace write failure on the closing `session_update` or a crash in the narrow window between writing a new shard's `session_meta` and its opening summary can leave the on-disk tail behind the in-memory transition.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Two distinct surfaces: in-session switching vs `/model` cross-session handoff

Collapsing `/model` and in-session switching into one command would force users either to mutate the original conversation whenever they want to branch onto another model or to lose their active Session ID, running terminals, and in-memory context on routine mid-task switches.

Keeping `/model` as a cross-session handoff preserves an ordinary source Session untouched as a clean checkpoint, while `Session.switchModel` handles in-place continuation along the best-effort ladder.

### Summarizing on the outgoing model vs the target model during `"compact"`

When history exceeds the target model's budget (or the user asks to compact), asking the target model to summarize raw oversized history could exceed the target's context window immediately and would pay a full uncached prompt read on the target.

Summarizing on the outgoing model keeps its prompt prefix eligible for cache reuse within its active window, while falling back to `[model_switch_from]` covers every case where the outgoing model is unreachable or fails to summarize.

### Three explicit modes with `"auto"` as the default

Defaulting to `"auto"` eliminates unnecessary summarization latency, token cost, and code-context loss when history fits the target while protecting smaller target windows through outgoing compaction when over budget.

Keeping `"compact"` lets users summarize heavy transcripts intentionally, and choosing `"preserve"` refuses whenever history cannot be preserved (`ModelSwitchRefusedError` in the SDK, HTTP `409` on the server) instead of compacting without confirmation.

### Omitting foreign reasoning vs wrapping `<thinking>` tags into assistant text

Converting foreign `thinking` blocks into visible assistant `text` wrapped in `<thinking>…</thinking>` tags causes target models to imitate literal `<thinking>` tags inside user-facing replies, wastes context budget on unverified foreign scratchpads, and clashes with model families where `<think>` and `</think>` are special control tokens.

Omitting foreign `thinking` and `inline_thinking` records, and inserting a minimal placeholder only when an assistant turn would otherwise hold zero serializable items, avoids prompt pollution and keeps role alternation valid.

### In-shard `"preserve"` and lazy shard rotation on `"compact"`

Rotating shards on `"preserve"` would either duplicate prior records on disk or break the rule that one open shard holds the active context, whereas eagerly opening a new shard on `"compact"` before the next message arrives would leave empty stub shards behind across consecutive or idle switches.

Keeping `"preserve"` inside the open shard and opening a `"compact"` switch's new shard lazily on the next Task avoids both duplicated records and empty shard files.

### Reusing `session_update` vs adding new AMSP record types

Adding a dedicated switch event or stamping model fields onto every `model_msg` would widen the closed AMSP record vocabulary unnecessarily.

Closing switches record a completed `compaction_end` before `session_update`, while lossless and zero-turn switches record `session_update` without a closing compaction span, so existing record types suffice.

## Prior art
[prior-art]: #prior-art

`pi-mono` supports in-session switching across Anthropic, OpenAI, and Gemini over one unified message list, preserving native thinking signatures only for matching models while stripping incompatible foreign reasoning and keeping tool-call pairs matched.

Codex CLI and OpenCode switch models in place over live history while offering manual `/compact` commands and automatic compaction near context limits, and Aider's Architect/Editor workflow pairs a reasoning model with an editing model over shared raw file context rather than lossy summaries.

MMSP separates portable `UniMessage` items from opaque `fidelity` maps, providing a clean wire-projection boundary at the LLM client layer.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Same-provider family signatures**: Wire projection checks exact `(provider, model_id)` and connection equality so the engine stays free of vendor rules.

  Whether MMSP later exposes adapter-level family compatibility so closely related model snapshots can retain native signatures can evolve independently without changing Trace files.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Single-turn model consultation**: Workflows could consult a second model for one turn against full in-shard context and switch back automatically.

---

## Changes

### v1.0.0

- Initial specification of session model switching across in-session switching (`auto`, `preserve`, and `compact`), cross-session `/model` handoff, cross-provider wire projection, unreachable-model recovery, and Trace replay.
