# PRFC-0046 Configurable Compaction Pipeline

[中文版](PRFC-0046-configurable-compaction.zh.md)

- Feature Name: `configurable-compaction`
- Start Date: 2026-12-01
- Related: [PRFC-0045](./PRFC-0045-model-compaction-threshold.md) "Per-Model Automatic Compaction Threshold", [PRFC-0043](./PRFC-0043-lossless-model-switch.md) "Optional Lossless In-Session Model Switching", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox"

## Summary
[summary]: #summary

This RFC makes context compaction configurable per Agent in `agent_state/system_config.yaml` through a small, statically validated set of built-in pipeline primitives, without introducing compaction plugins.

An Agent's `compaction` block keeps all existing flat fields and compiles them to the default pipeline when `steps` is omitted, requiring no migration for Agents already on disk.

When `steps` is present, shard rotation executes the steps selected in declared order from five orthogonal built-in primitives: `mask_observations`, `keep_tail`, `summarize`, `restore_state`, and `handoff_fallback`, alongside an optional cold-cache `pre_turn` microcompaction rule and two trigger and guard settings (`post_turn_ratio` and `max_consecutive_failures`).

To carry recent exchanges across shard rotation without copying historical `model_msg` records into the new Trace shard or duplicating chat bubbles in the Web App, `keep_tail` records a verified cross-shard slice pointer inside the new shard's engine-authored opening that live rotation, Session resumption, and context-breakdown readers materialize from immutable predecessor shards.

With these five primitives alone, 5 to 27 lines of YAML express cache-preserving summarization with working-state restoration, post-turn soft-threshold compaction, sliding-window tail retention, zero-LLM observation masking, auxiliary cheap-model state checkpoints, and clean window resets.

## Motivation
[motivation]: #motivation

### One fixed compaction flow cannot fit every Agent workload

Today, every Agent chooses between two hardcoded compaction behaviors: `mode: summarize`, which summarizes the whole closing context into prose and drops all raw turns, and `mode: discard`, which clears history at a Task boundary.

Different Agent workloads fail on opposite sides of that binary choice:

- **Interactive coding Agents** lose exact line numbers, recent compiler diagnostics, active file views, and awareness of running background processes when `summarize` replaces the most recent turns with prose.

  Right after compaction, the model spends extra turns re-reading files it edited seconds earlier or spawns duplicate dev servers and subagents that are still running.

- **High-throughput tool loops and benchmark Agents** fill most of their window with superseded file reads and verbose command logs while their reasoning stays short.

  Paying latency and output tokens for an LLM summary on every rotation is unnecessary when masking stale tool outputs and keeping a 40K-token recent window reclaims most of the window in zero model calls.

- **Long multi-turn user sessions** often finish a Task at 88% of their [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) and then hit mid-Task compaction three tool calls into the user's next request.

  Compacting at the earlier Task boundary would have started the new request cleanly without interrupting tool execution.

- **Cost-sensitive background Agents** running on frontier models may prefer writing a structured checkpoint with a fast auxiliary model, or recovering from a compaction context overflow by trimming the oldest exchanges rather than dropping immediately to a bare Trace quote.

### Plugins are the wrong boundary for compaction

Compaction sits inside the Session's tightest inner loop: it governs prompt-cache prefix layout, tool-call pairing invariants, Trace shard rotation, session fork rewriting, and crash recovery.

Exposing arbitrary plugin code at that boundary would carry plugin packaging, sandboxing, version skew, and non-deterministic replay hazards into core Session state.

Across production coding harnesses, seemingly different compaction designs are all compositions of the same five operations: masking stale tool observations, keeping a bounded verbatim tail, running an LLM summary, restoring working state from known session facts, and falling back deterministically when no summary is produced.

Providing those five operations as built-in, statically validated primitives inside `system_config.yaml` gives each Agent full algorithmic control as readable YAML while keeping replay, caching, and confinement guarantees inside the core engine.

### Naive tail copying and per-turn pruning break PenguinHarness invariants

Two mechanisms from other harnesses break if transplanted naively into PenguinHarness:

- **Mutating tool outputs in memory on every turn** changes the request prefix on every turn, invalidating upstream prompt caches and turning cheap cache reads into full-price uncached input across a 200K-to-1M window.

- **Copying retained `model_msg` records into the next Trace shard** breaks transcript rendering and message-based context estimates.

  In PenguinHarness, one Trace shard equals one model context: the history viewer concatenates all shards of a Session (`_001.jsonl`, `_002.jsonl`, …) to render the conversation, whereas Session resumption starts from the latest shard.

  Copying retained turns from `_001.jsonl` into `_002.jsonl` would render duplicate user prompts, assistant replies, and tool cards in the UI and distort message-based context breakdowns, while omitting them completely without a durable reference would lose the retained tail after a server restart.

The pipeline design must preserve cache-eligible prompt prefixes and keep Trace shards zero-copy while making Session resumption, context breakdowns, and session forking deterministic.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Compaction pipeline**: the ordered `steps` list under `compaction` in `system_config.yaml` that shapes history and builds the next context's opening when a Trace shard rotates.

- **Observation masking**: replacing bulky older `tool_call_output` bodies (and optionally historical images) in memory with compact one-line placeholders while keeping every `tool_call` paired one-to-one with its `tool_call_output`.

- **Evicted prefix and retained tail**: the two contiguous halves produced when `keep_tail` partitions the closing context's canonical committed history at a closed tool-call boundary.

  Without `keep_tail`, the entire committed history belongs to the evicted prefix and the retained tail is empty.

- **Cross-shard slice pointer**: a verified trailer line inside the rotated shard's engine-authored opening naming up to four immutable predecessor shard segments by tool-closed committed turn range, source turn count, and source-qualified masked slot identifiers.

  Live rotation, Session resumption, and context-breakdown readers materialize those segments without copying `model_msg` lines into the new shard.

- **Working-state restoration**: assembling deterministic, confined sections from evicted user prompts, active workspace files, Session scratchpad files, and live background tasks directly inside the context opening without extra LLM calls.

- **Cold-cache pre-turn pass**: an optional `pre_turn.mask_observations` rule evaluated before attempt 1 of an ordinary turn once elapsed idle minutes reach an owner-selected idle-expiry heuristic floor and token savings reach a configured minimum.

- **Post-turn soft ratio**: an optional `post_turn_ratio` fraction in `[0.50, 1.0]` of an enabled [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) at which a Session compacts proactively once a Task finishes, avoiding mid-Task compaction on the next request.

- **Compaction circuit breaker**: `max_consecutive_failures` (default `3`), which skips repeated failing automatic `summarize` calls in favor of deterministic steps and pauses automatic triggers in the current context after repeated fatal opener failures.

### Trigger and guard knobs

The top level of `compaction` accepts four trigger and guard settings:

- `max_context_length`: optional integer, following [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation).

  Omitting it uses the running model's automatic threshold (once [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) is active, or today's default until then); a positive integer sets a manual threshold capped by the window; `-1` (and legacy `<= 0` values on disk) disables context-size triggers.

- `max_session_turns`: optional integer (`-1` by default; `<= 0` disables turn-count triggers), triggering compaction with reason `turns` when completed ordinary requests in the current context reach a positive limit.

- `post_turn_ratio`: optional number in `[0.50, 1.0]`, active only when context-size compaction is enabled (`effective_threshold > 0`).

  Mid-Task checkpoints still compare against the full threshold (`1.0`), whereas a Task-boundary checkpoint (no tool calls on the completed turn, empty steering queue, and zero pending background notices) triggers compaction with reason `context` once the last completed ordinary main-session request's positive reported `token_usage.request.total` reaches `max(1, floor(post_turn_ratio * effective_threshold))`.

- `max_consecutive_failures`: optional positive integer (`3` by default).

  It bounds consecutive automatic compaction failures so a broken auxiliary model or unreachable context opener never traps a Session in an automatic retry loop.

### The five built-in pipeline primitives

Each entry in `steps` is a single-key map naming one of five built-in primitives, ordered across four pipeline stages: history shaping (`mask_observations` and `keep_tail`, in either order), LLM summarization (`summarize`), working-state assembly (`restore_state`), and deterministic fallback (`handoff_fallback`):

1. **`mask_observations`**: replaces bulky older `tool_call_output` bodies with a compact one-line summary naming the tool, target path or command summary, original character count, and source Trace shard filename, while keeping every `tool_call` and `tool_call_output` paired one-to-one.

   It supports `keep_recent_calls` (default `10`), `keep_recent_tokens` (default `0`), `min_output_tokens` (default `200`, governing text output masking and read deduplication), `dedupe_file_reads` (default `false`, masking earlier text `read_file` views superseded within the same uninterrupted Task read epoch by a later untruncated read whose rendered lines match byte-for-byte across the earlier span), and `strip_images` (default `false`, replacing older historical user and tool-output images outside the protected window with text notes regardless of `min_output_tokens`).

   It may also appear under `pre_turn` when paired with mandatory `idle_minutes` (`>= 5`, an owner-selected idle heuristic that should be set at or above the active provider cache TTL when preserving longer-lived caches) and `min_savings_tokens` (`>= 1`) guards.

2. **`keep_tail`**: retains recent complete tool-closed turns across shard rotation via a cross-shard slice pointer, bounded by `turns` (maximum turn count), `max_tokens` (maximum estimated tokens), or both.

   When both are given, both bounds hold.

   Placing `mask_observations` before `keep_tail` masks stale tool outputs first so `keep_tail.max_tokens` packs more turns into the window; placing `keep_tail` before `mask_observations` slices raw turns first and masks older outputs within that slice.

3. **`summarize`**: produces a structured summary via one or more controlled LLM requests.

   By default (`model` omitted), it runs in-band on the active context's model client with its frozen system prompt and toolset so cache-eligible prefix bytes stay intact, allowing up to `max_rounds` (default `8`) gated read-only and scratchpad tool rounds with `reminder`.

   Setting `model: { provider, model_id }` runs an out-of-band summary on a configured auxiliary model (`max_rounds` defaults to `0`).

   Setting `strip_analysis: true` strips `[analysis]…[/analysis]` and `<analysis>…</analysis>` reasoning scratchpads outside the summary block before extracting the summary text.

   Setting `overflow_trim_head: true` recovers from post-image-retry `rejected` errors on the summary call by dropping the oldest tool-closed turns from the evicted prefix on an ephemeral client copy and retrying up to three times before falling back.

   Manual `/compact [focus]` in the SDK, HTTP API, CLI, and Web App composer passes the caller's `focus` instruction for that single compaction without modifying `system_config.yaml`.

4. **`restore_state`**: assembles zero-LLM working-state sections directly inside `[context_summary]` (or a compacting switch's `[model_switch_from]` opening) so the Web App folds them into the compaction banner with zero extra chat bubbles and the new shard's prompt prefix stays fixed across turns:

   - `recent_user_messages_tokens`: quotes conversational human prompts and human `[user_steering]` instructions (`sender` `"user"` or absent) from the evicted prefix in chronological order up to a token budget, excluding shard-head engine openings, harness or parent-agent notices, and turns already kept in `keep_tail`.

   - `recent_files` (`boolean` or `{ max_files?, max_tokens_per_file?, max_total_tokens? }`): re-reads up to `max_files` (default `5`) recently read or edited workspace text files from disk through the Session's confined file capability, bounded by `max_tokens_per_file` (default `5000`) and `max_total_tokens` (default `25000`), skipping files whose current restored slice is already supplied intact in `keep_tail`, Sessions that deny all tool access, secret stores and their aliases, binary files, configured masked paths, and any path escaping Workspace [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) containment.

   - `scratchpad_files` (`boolean` or `{ max_plan_tokens?, max_files? }`): inlines the Session scratchpad's `PLAN.md` (up to `max_plan_tokens`, default `4000`) and lists up to `max_files` (default `20`) `handoff/` and scratchpad regular files with byte sizes under the same authorization and canonical scratchpad containment checks, sparing the next context a blind directory listing.

   - `running_background_tasks`: snapshots live, directly addressable background `exec_command` sessions (`process_id` and command summary) and direct child background `run_subagent` sessions (`subagent_id` and task summary) at the moment of compaction so the model checks them before spawning duplicates.

5. **`handoff_fallback`**: supplies a deterministic opening when `summarize` is omitted, skipped by the circuit breaker, or fails (`mode: handoff_note`, optionally customized with `template`), or resets the context cleanly at a Task boundary (`mode: discard`, valid only as the sole step).

   Every non-discard pipeline that omits `handoff_fallback` appends `handoff_fallback: { mode: handoff_note }` implicitly.

### Six compaction strategies in YAML

The same five primitives express six established compaction strategies in `system_config.yaml`:

#### 1. Cache-preserving summary with state restoration and cold-cache microcompaction (Claude Code style)

```yaml
compaction:
  max_consecutive_failures: 3
  pre_turn:
    mask_observations:
      idle_minutes: 6
      min_savings_tokens: 20000
      keep_recent_calls: 8
  steps:
    - summarize:
        strip_analysis: true
        max_rounds: 8
    - restore_state:
        recent_files:
          max_files: 5
          max_tokens_per_file: 5000
          max_total_tokens: 25000
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 2. Post-turn soft threshold with head-trimming summary and 20K user history (OpenAI Codex style)

```yaml
compaction:
  post_turn_ratio: 0.85
  steps:
    - keep_tail:
        max_tokens: 16000
    - summarize:
        strip_analysis: true
        overflow_trim_head: true
        max_rounds: 0
    - restore_state:
        recent_user_messages_tokens: 20000
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 3. Prefix summary with intact cross-shard sliding window (`pi` style)

```yaml
compaction:
  steps:
    - keep_tail:
        max_tokens: 20000
    - summarize:
        strip_analysis: true
        max_rounds: 3
    - handoff_fallback:
        mode: handoff_note
```

#### 4. Zero-LLM amortized observation masking and file-read deduplication (SWE-agent / JetBrains style)

```yaml
compaction:
  steps:
    - mask_observations:
        keep_recent_calls: 10
        dedupe_file_reads: true
        strip_images: true
    - keep_tail:
        max_tokens: 40000
    - restore_state:
        recent_files:
          max_files: 5
          max_tokens_per_file: 4000
          max_total_tokens: 20000
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 5. Auxiliary cheap-model structured state checkpoint (`ACON` style)

```yaml
compaction:
  max_consecutive_failures: 3
  steps:
    - mask_observations:
        keep_recent_calls: 6
        dedupe_file_reads: true
    - keep_tail:
        turns: 6
        max_tokens: 16000
    - summarize:
        model:
          provider: anthropic
          model_id: claude-haiku-4-5
        strip_analysis: true
        prompt: |
          Compress the evicted history into a structured state checkpoint:
          [summary]
          ## Goal and invariants
          ## Verified progress
          ## Failed attempts and error counts (do not repeat)
          ## Active files and next step
          [/summary]
    - restore_state:
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 6. Clean window reset at Task boundary (`discard`)

```yaml
compaction:
  post_turn_ratio: 0.90
  steps:
    - handoff_fallback:
        mode: discard
```

### Backward compatibility and settings coexistence

Existing Agents on disk require no file migration.

When `steps` is absent, `mode: discard` compiles to the single-step `discard` pipeline above, and `mode: summarize` (or an omitted `mode`) compiles with absent-only (`undefined`) fallbacks so explicit `max_rounds: 0` and intentionally blank strings (`""`) keep their existing meaning:

```yaml
compaction:
  steps:
    - summarize:
        prompt: <compaction.prompt if defined, else built-in default>
        max_rounds: <compaction.max_rounds if defined, else 8>
        reminder: <compaction.reminder if defined, else built-in default>
    - handoff_fallback:
        mode: handoff_note
        template: <compaction.handoff_note if defined, else built-in default>
```

Legacy flat configs retain their existing behavior while gaining three safety refinements from this RFC: the `max_consecutive_failures` circuit breaker (default `3`), the opening headroom cap, and the one-line direct-summary instruction when effective `max_rounds` is `0`.

Because existing Agents on disk already carry a pre-seeded `mode: summarize`, adding a non-discard `steps` list alongside `mode: summarize` works directly with `steps` taking precedence; only contradictory pairings (`mode: discard` alongside non-discard `steps`, or `mode: summarize` alongside a `discard` `steps` pipeline) fail validation.

Partial updates through Agent settings (`PUT /api/projects/:projectId/agents/:agentId/config`) distinguish omission from `null` deletion: omitting a field leaves the stored YAML key unchanged; `maxContextLength: null` deletes `max_context_length` (returning to automatic per [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation)); `preTurn: null` or `postTurnRatio: null` deletes `pre_turn` or `post_turn_ratio`; saving a non-empty `steps` list removes any redundant top-level `mode`; and passing `steps: null` alongside a flat `mode` removes `steps` and returns to flat mode.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Static validation and live reload

Compaction stays in the live runtime tier: the Session refreshes `compaction` from `system_config.yaml` before evaluating `pre_turn`, at every post-request checkpoint, and at manual `/compact` entry, cached by file identity (modification timestamp, byte size, and inode) plus the active model entry's `context_window` and raw `pricing` shape.

Static validation enforces structural and numeric bounds before a config is saved through the API or CLI, and before live reload adopts changes from disk:

- Unknown keys inside `compaction`, `pre_turn`, any `steps` map, `summarize.model`, or `restore_state` sub-objects are rejected.

- `steps` must be a non-empty sequence of single-key maps chosen from `mask_observations`, `keep_tail`, `summarize`, `restore_state`, and `handoff_fallback`, with at most one entry of each kind.

- Steps must follow non-decreasing stage order: Stage 1 (`mask_observations` and `keep_tail`, in either relative order), Stage 2 (`summarize`), Stage 3 (`restore_state`), and Stage 4 (`handoff_fallback`).

  This statically rejects broken permutations such as placing `keep_tail` after `summarize` or `restore_state`, or placing `handoff_fallback` before `summarize`.

- `handoff_fallback: { mode: discard }` must be the sole entry in `steps`.

- Contradictory top-level `mode` pairings (`mode: discard` with non-discard `steps`, or `mode: summarize` with `discard` `steps`) are rejected; defined top-level `prompt`, `reminder`, and `handoff_note` act as fallbacks when a `summarize` or `handoff_fallback` step leaves its own key `undefined`, while defined top-level `max_rounds` (`>= 0` integer) applies only to in-band `summarize` (`model` omitted; out-of-band `summarize.model` defaults `max_rounds` to `0` unless `max_rounds` is explicitly defined on the `summarize` step).

- `keep_tail` requires at least one of `turns` and `max_tokens`, and **every** supplied field on `keep_tail` must be an integer `>= 1`.

- `mask_observations` validates `keep_recent_calls` and `keep_recent_tokens` as integers `>= 0`, `min_output_tokens` as an integer `>= 1`, and `dedupe_file_reads` and `strip_images` as booleans; under `pre_turn`, only `mask_observations` is permitted and both `idle_minutes` (finite number `>= 5`) and `min_savings_tokens` (integer `>= 1`) are mandatory.

- `summarize` validates `max_rounds` as an integer `>= 0`, `strip_analysis` and `overflow_trim_head` as booleans, `prompt` and `reminder` as strings, and `summarize.model` as `{ provider, model_id }` with two non-empty strings.

- `restore_state` validates `recent_user_messages_tokens` as an integer `>= 1` when supplied, `recent_files` as either a boolean or `{ max_files?, max_tokens_per_file?, max_total_tokens? }` with integer fields `>= 1`, `scratchpad_files` as either a boolean or `{ max_plan_tokens?, max_files? }` with integer fields `>= 1`, and `running_background_tasks` as a boolean.

- `post_turn_ratio` must be a finite number in `[0.50, 1.0]`, and `max_consecutive_failures` must be an integer `>= 1`.

Saving an invalid config through the Agent configuration API or CLI returns HTTP `400` with the validation reason.

If `system_config.yaml` is hand-edited on disk into an invalid shape while a Session is running, live reload rejects the update, logs one warning, and keeps the last valid compiled pipeline in force without aborting the active run.

### Canonical turn materialization and sequential pipeline execution

Both live execution and Trace recovery share one canonical turn-materialization algorithm over a shard (`<session_id>_<index>.jsonl`, matching `^(.+)_(\d{3,})\.jsonl$` with numeric `<index>` comparison):

- Replaying a shard's main-session records (`origin` absent) strictly prior to any completed closing `compaction_begin` tracks the active `(provider, model_id)` timeline across `session_meta` and uncompacted `session_update` records ([PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)), drops uncommitted request attempts (preserving `image_rejected` input replacements), excludes isolated compaction traffic (every prompt, reminder, `request_begin.isolated: true`, assistant output, and tool output owned by an isolated compaction attempt), separates any shard-head engine opening (`prior_opening`: the `sender: "harness"` opening — extracting and reversibly decoding any self-contained `[Carried user request]` block once out of `prior_opening` into `carried_user_inputs`, which belongs to pending `carryOver` before `T_0` commits and forms the leading items of canonical `T_0.user_inputs` once `T_0` commits — or a legacy sender-less `[context_summary]` / `<context_summary>` or same-Session `[model_switch_from]` preceding the shard's first `request_begin`, recognized for display, `prior_opening` text, and fork rewriting while never granting slice-pointer authority without `sender: "harness"` or a matching trusted closure checkpoint) as a distinct canonical component rather than keeping `prior_opening` inside Turn `0`'s conversational user items, and records only Trace-persisted conversational items (excluding transient in-memory-only `[turn_retried]` or `[turn_aborted]` notes once a request commits).

- Every committed request `k = 0, 1, …` forms one **tool-closed canonical turn** `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)`, where `T_k.user_inputs` holds Request `k`'s non-`tool_call_output` `role: "user"` items, `T_k.assistant` holds Request `k`'s committed `role: "assistant"` items, and `T_k.tool_outputs` holds the ordered `tool_call_output` items answering `T_k.assistant`'s `tool_call`s in declaration order — matched from eligible persisted `tool_call_output` records **anywhere on the shard prior to the freeze boundary** (including concurrent tool completions persisted inside Request `k`'s own `request_begin .. request_end` span, in Request `k + 1`'s committed input, or after the final committed request's `request_end`), synthesizing one shared deterministic unanswered-`tool_call` backfill placeholder across live interruption and process-exit replay **only** when no persisted output exists for that `tool_call_id`.

- When shard rotation starts on a closing context (`compaction_begin`), the engine freezes its pipeline input strictly prior to that `compaction_begin` from the context's `prior_opening` (if any) and its canonical committed turn list (any inherited cross-shard slice resolved when the context opened, with cumulative open-shard `pre_turn` masks applied, followed by this shard's committed turns `T_0, T_1, …`); in-band tool rounds inside the closing compaction span belong to the compaction loop itself and enter main history only if that compaction span is abandoned (`aborted`, `fatal`, `retryable`).

- Trailing uncommitted synthetic transcripts (`[turn_aborted]` and `[turn_retried]`) at the end of the closing context belong to no committed turn and never enter `retained_tail`: they are folded into `summarize` attempts and consumed **only** when `summarize` adopts a non-empty summary or on an explicit `discard` reset, remaining in pending `carryOver` (and staged closure state) whenever `summarize` is omitted, skipped by the circuit breaker, or fails.

- When both `context` (full threshold or `post_turn_ratio`) and `turns` (`max_session_turns`) are satisfied at the same checkpoint, `reason: "context"` takes priority; if new steering messages or background notices arrive while a proactive `post_turn_ratio` compaction is in flight, the engine rechecks both live queues after rotation and continues the Task immediately in the new context when non-empty.

Initially, all committed turns sit in `evicted_prefix`, `retained_tail` is empty, `summary_body` is `null`, and `restored_sections` is empty.

The engine executes `steps` in declared order, followed by implicit `handoff_fallback: { mode: handoff_note }` when `handoff_fallback` is omitted:

1. **Tool-closed turn partitioning (`keep_tail`)**:

   Because every canonical turn `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)` owns the exact `tool_call_output` batch answering its own `tool_call`s while any concurrent `[user_steering]` or human prompt sent alongside those outputs belongs to `T_{k+1}.user_inputs`, **every boundary between `T_{k-1}` and `T_k` is already a closed tool boundary**.

   Cutting between `T_{start-1}` and `T_start` excludes `T_{start-1}.tool_outputs` while retaining `T_start.user_inputs`, guaranteeing that the opening (`role: "user"`) is followed either by `T_start.user_inputs` (merged on the wire) or directly by `T_start.assistant` whose own `tool_call`s are followed immediately by `T_start.tool_outputs` — never splitting a `tool_call` from its output and never starting `retained_tail` with an orphan `tool_call_output`.

   `keep_tail` walks backward from the newest canonical turn within `turns` (when set, leaving `prior_opening` outside turn counting), `max_tokens` (when set, using post-mask token estimates if `mask_observations` already ran or raw estimates otherwise), the `4`-shard segment ceiling (dropping any fifth or older predecessor shard segment at a turn boundary right in Stage 1 so those turns remain in `evicted_prefix` for `summarize` and `restore_state`), and the rotation's upfront tail ceiling (leaving at least `min(2048, initial_message_headroom)` tokens of `initial_message_headroom = max(0, soft_limit - target_base_tokens - initial_framing_and_pending_tokens)` for `summarize` or `handoff_note`, subject to iterative full-payload verification in Stage 5).

   If the newest single canonical turn alone exceeds the applicable token bound, `retained_tail` is empty.

2. **Observation and image masking (`mask_observations`)**:

   When `mask_observations` precedes `keep_tail`, it runs across the full committed turn list (protecting the newest `keep_recent_calls` tool outputs and `keep_recent_tokens` tokens measured from the tail) so `keep_tail` counts post-mask sizes.

   When `keep_tail` precedes `mask_observations`, `mask_observations` runs on `retained_tail` (protecting its newest `keep_recent_calls` and `keep_recent_tokens`) and, when an isolated `summarize.model` or `overflow_trim_head` client follows, also masks eligible outputs in `evicted_prefix`; when `keep_tail` is omitted altogether (`retained_tail` empty), `mask_observations` masks eligible outputs in `evicted_prefix` for isolated `summarize.model` and `overflow_trim_head` clients while leaving in-band `summarize`'s warm active-client prefix untouched.

   Every maskable slot is addressed by a **source-qualified slot key** scoped to its defining source (`local` for a shard's own local turns inside that shard's `request_begin.{masked_slots, stripped_image_slots}` — translated to numeric `<shard_index>` when serialized into a successor shard's `Retained context slice:` — and numeric `<pred_shard_index>` for inherited predecessor-shard turns) plus `0`-based turn ordinal: `<source>:<turn_ordinal>:o<output_index>` (verified against `tool_call_id`) for `T_k.tool_outputs` entries and their attached images, and `<source>:<turn_ordinal>:u<input_index>` for standalone user `image_url` / image `inline_data` items in `T_k.user_inputs`.

   Precedence across options is deterministic:

   - **Minimum text size first**: Any `tool_call_output` whose estimated text size is strictly below `min_output_tokens` (default `200`) keeps its `output` text untouched across text-masking rules, including `dedupe_file_reads`.

   - **Content-verified `dedupe_file_reads` within one Task read epoch**: When `dedupe_file_reads: true`, completed text `read_file` calls (`>= min_output_tokens`, excluding image payloads and vision-described image reads) are grouped by canonical path within uninterrupted read epochs inside a single Task — any non-read-only tool call (including `edit_file`, `write_file`, `exec_command`, `input_command`, `run_subagent`, `input_subagent`, and MCP tools) **or** any human prompt / Task boundary starts a fresh epoch.

     A `read_file` can act as a **covering read** only when its output has zero truncation markers — excluding per-line truncation (`… [line truncated]`), output-budget cuts (`(output limit reached)` or hard-cut rows lacking the rendered line-number tab prefix), and Environment cap cuts (`[output truncated: …]`).

     Within one read epoch, an earlier read whose returned `[start, end]` line span is completely covered by a later untruncated covering `read_file` of the same canonical path **and** whose rendered lines across `[start, end]` match that covering read byte-for-byte (detecting mid-Task background or external edits without extra disk I/O) is masked even if it sits inside `keep_recent_calls` or `keep_recent_tokens`, while that latest covering read stays unmasked unless aged out outside `keep_recent_calls` and `keep_recent_tokens`.

   - **Masking payload and independent `strip_images`**: Masking a `tool_call_output` replaces `output` text and clears `tool_call_output.images` on that masked record in memory:

     ```text
     [observation masked: <tool_name> <target_summary> (<count> chars); Trace shard: <shard_filename>]
     ```

     When `strip_images: true`, standalone user `image_url` and image `inline_data` records (`<source>:<k>:u<m>`) plus `tool_call_output.images` on otherwise unmasked tool outputs (`<source>:<k>:o<m>`, regardless of whether `output` text is below `min_output_tokens`) outside the `keep_recent_calls` / `keep_recent_tokens` window are replaced in memory with `[image stripped during compaction; Trace shard: <shard_filename>]`; when `strip_images: false`, images on unmasked records stay intact.

3. **In-band and out-of-band summarization (`summarize`)**:

   - **Empty `evicted_prefix` short-circuit**: If `evicted_prefix` contains zero committed turns, no `prior_opening` semantic body, and zero residual user text on an automatic trigger (`context` or `turns`), `summarize` is skipped without error (zero-LLM path) and execution proceeds directly to `restore_state` and `handoff_fallback`.

   - **In-band warm-prefix rule (`model` omitted)**: In-band `summarize` NEVER mutates the active model client's already-committed history prior to issuing the compaction prompt, even if `mask_observations` or `keep_tail` ran in Stage 1.

     To keep the tool conversation valid mid-Task (or after an interrupted tool turn), any pending `tool_call_output` batch (ordered to match the active client's final committed `assistant` `tool_call`s, including pairing backfills) is folded **ahead of the compaction prompt inside that single user turn**, preserving cache-eligible prefix bytes across every committed turn (actual cache hits remain subject to provider TTL and caching rules).

     When `retained_tail` is non-empty, the compaction prompt appends a boundary note identifying the first retained turn so the model summarizes `evicted_prefix` without repeating verbatim turns that follow; when manual `focus` is non-empty, the compaction prompt appends `Compaction focus (user-supplied): <focus>` once across in-band, auxiliary, and overflow-retry calls; and whenever effective `max_rounds` is `0`, `summarize` appends a one-line direct-summary instruction overriding multi-round tool guidance so the model answers directly with `[summary]…[/summary]` without calling tools.

   - **Out-of-band auxiliary model (`summarize.model`)**: The engine looks up `{ provider, model_id }` in `.project_config.toml` `[[models]]` and checks local credential and isolated-client seeding capability.

     If the entry is missing, locally unconfigured, or lacks isolated client seeding before dispatch, `summarize` records a recoverable failure using the existing AMSP `error_code: "unsupported"` (reserving `"auth"` and `"denied"` for upstream provider responses); on an automatic trigger it increments `consecutive_summarize_failures`, and in all cases falls through cleanly to `restore_state` and `handoff_fallback`.

     When configured, `[prior_opening_semantic_body, ...evicted_prefix]` (stripping engine slice/Trace trailers from `prior_opening` while preserving earlier summary goals and restored context, and prepending `[Earlier context]` at index `0` if `prior_opening` is absent and the first turn has empty `user_inputs`) is projected onto the auxiliary `ModelRef` via [PRFC-0043 wire projection](./PRFC-0043-lossless-model-switch.md#reference-level-explanation) (mapping `tool_call_id`s consistently across seeded turns and trailing tool outputs): client history is seeded **up through `evicted_prefix`'s final `assistant` turn** (`[]` when `evicted_prefix` has zero turns), and any `prior_opening_semantic_body` (when `evicted_prefix` has zero turns), final `T_last.tool_outputs` batch, uncommitted residual text, and manual `focus` are folded with the compaction prompt into the standalone client's first request input (`max_rounds` defaults to `0`, attaching no tools when `0`, or applying the existing read-only and scratchpad-write tool gate when `> 0`).

   - **AMSP accounting and isolated-attempt ownership**: Under the [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) closed-vocabulary rule, no existing record can identify an auxiliary compaction model (since emitting `session_update` would falsely switch the Session) or scope an isolated compaction execution away from the main client's history and pending input.

     `request_begin` therefore gains optional additive `provider?: string`, `model_id?: string` (stamped whenever an attempt executes on a configured `summarize.model`, including its tool rounds and any `overflow_trim_head` retries on that model), and `isolated?: true` (stamped on all `summarize.model` and ephemeral `overflow_trim_head` attempts), while **emitting standard `token_usage` once whenever the provider reports usage on an attempt** (leaving `token_usage` absent on usage-free failed attempts rather than fabricating zero counts) and keeping native stream delivery (including every opened main context's `session_meta`) unchanged.

     Native AMSP stream aggregators (`collectRun` / `RunCollector` over `request_begin`, `token_usage`, `request_end`, `compaction_begin`, `compaction_end`, and `[DONE]`) remain intact, **both** server `UsageRecorder` and Trace cost/breakdown readers attribute reported compaction `token_usage` to the active attempt's `request_begin.{provider, model_id}` when present (falling back to the Session's active model), ordinary trigger occupancy (`lastRequestTotal`, updated both live and during `resumeTrace` strictly from completed ordinary main-session requests outside compaction spans with positive `token_usage.request.total`) stays unpolluted, and isolated compaction execution owns its own isolated input/output/pending lane: at `compaction_begin`, the main context's pending batch is checkpointed separately so no prompt, reminder, assistant turn, or isolated tool-round `tool_call_output` of an `isolated: true` execution ever consumes from or leaks into the main client's history or pending batch if the compaction span is abandoned (`aborted`, `fatal`, `retryable`).

   - **Dual-form analysis stripping and empty-summary guard**: `extractSummary` continues to accept `[summary]…[/summary]`, legacy `<summary>…</summary>`, and mixed-bracket closes (`[/summary>`, `</summary]`).

     When `strip_analysis: true`, top-level `[analysis]…[/analysis]` and `<analysis>…</analysis>` blocks outside the matched summary span (plus unclosed trailing `[analysis]` / `<analysis>` blocks when no summary open tag is present) are stripped first; if the extracted summary string is empty (`""`), the attempt is treated as a `malformed` summary failure rather than adopting an empty summary.

   - **Head-trimming overflow recovery (`overflow_trim_head`)**: When `overflow_trim_head: true` and a `summarize` attempt fails with `error_code: "rejected"` (after standard `image_rejected` replacement retry when applicable, stopping immediately on `aborted` or non-`rejected` terminal statuses), `summarize` constructs an **ephemeral isolated client on `summarize`'s configured model** (the active model with `isolated: true` when `summarize.model` is omitted, or `summarize.model` with `{ provider, model_id, isolated: true }` when configured, attaching no tools with `max_rounds: 0`) seeded from `[prior_opening_semantic_body, ...evicted_prefix]` without mutating the active main client (preserving any earlier committed non-isolated in-band tool rounds on the main client if the compaction later aborts, or falling through to `handoff_fallback` if isolated client seeding is unavailable).

     Each retry (up to `3`) drops whole canonical turns from the oldest head of `evicted_prefix` totaling at least `20%` of remaining `evicted_prefix` turn tokens (retaining `prior_opening_semantic_body` ahead of remaining turns while turns remain), prepends the `role: "user"` framing line `[N earliest turns trimmed to fit context window]` at index `0` (guaranteeing seeded history starts on `role: "user"` and ends on `role: "assistant"` before folding final `T_last.tool_outputs`, residual input, manual `focus`, and the compaction prompt), and falls through to `handoff_fallback` if zero evictable items remain or all `3` retries fail.

   - **Manual `/compact [focus]` across all four surfaces**: At entry, the Session refreshes and snapshots the effective `compaction` pipeline **once** across validation, `compactability()`, and execution, trimming optional `focus` (whitespace-only normalizes to omitted) and validating `<= 4,000` UTF-16 code units before compactability checks:

     - **HTTP `POST /api/sessions/:sessionId/compact`**: accepts an empty body or JSON `{ focus?: string }`, returning `202` on acceptance; invalid JSON, non-string `focus`, `focus.length > 4000`, or non-empty `focus` on a `discard` pipeline returns `400 invalid_request`, while unavailable compaction continues to return `409` with `nothing_to_compact`, `already_compacted`, or `compaction_not_configured`.

     - **Core SDK `Session.compact({ focus? })`**: throws a synchronous validation error before starting rotation on invalid `focus` or `discard` + non-empty `focus`, and otherwise preserves its existing zero-record no-op return (without bootstrapping an untouched Session) whenever `compactability() !== "ok"`.

     - **CLI `/compact [focus]` and Web App composer `/compact [focus]`**: accept both bare `/compact` and `/compact <focus>`, passing `<focus>` to the compaction endpoint rather than sending `/compact <focus>` as a chat message.

4. **Confined working-state restoration (`restore_state`)**:

   When assembling or updating a Session's sandbox state, the host passes an authoritative restoration policy snapshot alongside the Session's `approvalMode` and `Policy`: persisted sandbox-card `maskPaths` are retained whenever the Sandbox switch is enabled — **including open-network `"Full Access"` and `"Always Ask"` presets** where OS command wrapping uses `UNCONFINED` — merged with any SDK/host-supplied `maskPaths` (and containing only explicit SDK/host-supplied `maskPaths` when the Sandbox switch is off).

   If the Session's effective approval or tool policy denies all tool/file access (including `approvalMode === "deny-all"` / the `"Denied All"` preset, or disabled file-read capability), `recent_files` and `scratchpad_files` restore nothing; otherwise, all restoration reads execute through the Session Environment's confined filesystem capability (`ToolFs` / `FsPort`, enforcing active sandbox/worker filesystem restrictions first) plus post-open containment checks (`O_NOFOLLOW` where supported and `fstat` / `realpath` `dev`/`ino` verification on local/worker descriptors, confirming a regular UTF-8 text file free of NUL bytes strictly inside the canonical root, outside canonicalized `maskPaths` subtrees, free of case-insensitive `.project_config.toml` and `.vault.toml` basenames on both lexical and canonical paths, and distinct in canonical path and `(dev, ino)` identity from the Project's `.project_config.toml` and Agent's `.vault.toml` / `agent_state` files so hardlink aliases are also rejected, skipping the read whenever containment or authorization cannot be established):

   - `recent_user_messages_tokens`: scans main-session records in `evicted_prefix` outside compaction spans; keeps (a) conversational `role: "user"` `text` records with `sender` `"user"` or absent (excluding only verified shard-head `[context_summary]` / `<context_summary>` and same-Session `[model_switch_from]` openings preceding a shard's first `request_begin`, rather than discarding later human prompts that mention marker text, and stripping only a leading cross-Session `/model` `[model_switch_from]` origin block while preserving its human prompt suffix) and (b) `[user_steering]` inner text whose `sender` is `"user"` or absent (excluding `"parent_agent"`, `"harness"`, and `"server"`); excludes `[background_task_done]`, hook continuations, and synthetic `[turn_aborted]` / `[turn_retried]` blocks; selects newest-backward within the token budget and renders chronologically.

   - `recent_files`: collects target paths from completed `read_file`, `edit_file`, and `write_file` calls in `evicted_prefix` ordered by most recent call; reads the current confined workspace text slice up to `max_tokens_per_file` (default `5000`); skips emitting that file only when `retained_tail` **after final headroom trimming** already supplies that exact current slice (either via an unmasked, untruncated `read_file` after the latest edit whose delivered text covers the restored slice byte-for-byte, or via a completed `write_file` with no subsequent edit whose `tool_call` `content` argument matches the current on-disk file across the restored slice); and caps output at `max_files` (default `5`) and `max_total_tokens` (default `25000`).

   - `scratchpad_files`: enforces the same authorization, confined capability, canonical scratchpad root containment, symlink/alias rejection, `maskPaths`, secret-store exclusion, and NUL/UTF-8 checks against this Session's canonical scratchpad root — inlining `<scratchpad>/PLAN.md` (capped at `max_plan_tokens`, default `4000`) and listing regular files inside `<scratchpad>/handoff/` and `<scratchpad>/` (up to `max_files`, default `20`, relative paths and byte sizes only).

   - `running_background_tasks`: snapshots only currently running handles directly addressable by this Session at compaction time — active background `exec_command` sessions (`process_id` and command summary) and running **direct child** subagents with non-null `subagent_id` (reading the task summary from the parent Session's matching `run_subagent` `tool_call` arguments, excluding nested grandchildren) — labeled with the compaction ISO timestamp as a point-in-time snapshot (`verify status before spawning duplicates`), and omitted when both lists are empty.

5. **Unified opening assembly, iterative full-payload headroom check, and `handoff_fallback`**:

   All five rotation outcomes share one assembly contract before wrapping the engine-authored opening (`[context_summary]`, or `[model_switch_from]` on a hand-off model switch):

   - **`discard` at a Task boundary**: emits `compaction_begin` (`mode: "discard"`) and `compaction_end` (`mode: "discard"`, `status: "completed"`), leaves `prior_opening` and `retained_tail` empty (publishing no opening on `_002.jsonl` unless carried human input from `_001.jsonl` requires a `[Carried user request]`-only `sender: "harness"` opening), and keeps deferred shard creation (`pendingTraceRotation`) so idle `discard` sessions write no empty shard file.

   - **`summarize` succeeded** (`summary_body` non-empty): `compaction_end` completes without `error_code`; opening body combines `summary_body`, surviving `restored_sections`, and any non-empty manual `Compaction focus: <focus>` section (rendered once).

   - **Intentional zero-LLM** (`summarize` omitted, or skipped on an empty automatic `evicted_prefix`): `compaction_end` completes **without** `error_code`; opening body combines `handoff_fallback` prose (using concise non-error zero-LLM continuity prose by default — noting any retained recent window and citing `{{TRACE_PATH}}` and scratchpad `handoff/` without false summary-failure wording — or rendering a custom `template` with `{{ERROR}}` set to `"none (LLM summarization not configured)"`), surviving `restored_sections`, and any non-empty manual `Compaction focus: <focus>` section.

   - **`summarize` failed or skipped by circuit breaker**: `compaction_end` carries `error_code` from the closed AMSP `ErrorCode` vocabulary together with its explanatory free-text `error_message`; opening body combines `handoff_fallback` prose (using `DEFAULT_COMPACTION_HANDOFF_NOTE` by default, or prepending `[request_error]` automatically if a custom `template` omits `{{ERROR}}`), surviving `restored_sections`, and any non-empty manual `Compaction focus: <focus>` section.

   - **Refused ordinary request hand-off (and self-contained carried user requests)**: runs under existing refusal guards (after `image_rejected` retry when applicable, with turn attempts remaining and `< 3` refusal hand-offs in the current run), skips both `summarize` and `keep_tail`, **overrides `discard` with `handoff_note` so mid-Task refusal never wipes history**, embeds the refused turn's user text items **once inside a protected, non-truncatable, reversibly escaped `[Carried user request]` engine block in the successor's `sender: "harness"` opening** (appended outside custom `handoff_fallback.template`, excluded from `{{USER_MESSAGES}}` historical quotes, and not pre-duplicated alongside the stored opening — and likewise used, preserving item boundaries/order with any non-text media items folded to standard text attachment or image-note lines, whenever **any** carried human input from the closing shard, whether already pending before closure on `discard` or non-`discard`, written behind `compaction_end` during an aborted bootstrap, or pending from an aborted Turn-`1` attempt before a `_002 -> _003` trim rotation, rides into a successor shard — so UI renders zero duplicate chat bubbles while `_002.jsonl` owns `T_0`'s prompt self-contained with zero extra predecessor shard dependencies across chained `keep_tail` rotations and standalone single-file imports), and appends surviving `restore_state` sections.

   Default `{{USER_MESSAGES}}` suppression inside `handoff_fallback` triggers only when `restore_state.recent_user_messages_tokens` retains a non-empty section **after** final headroom trimming and no custom `template` explicitly names `{{USER_MESSAGES}}`.

   - **Iterative full-payload first-request headroom check (at closure and at first-request dispatch)**: Let `W` be the target model's usable window (`floor(context_window)` when `>= 4,096`, else `128,000` per [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation)), and let `window_ceiling` be `W - reserve(W)` when context-size compaction is enabled, or `W` minus the output safety margin and minimum output floor when disabled (`max_context_length <= 0`, matching [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation); unbounded only when disabled with no usable `context_window`).

     When context-size compaction is enabled (`effective_threshold > 0`), let `effective_trigger = max(1, floor(post_turn_ratio * effective_threshold))` when `post_turn_ratio` is set and `effective_threshold` otherwise, let `hard_limit = min(window_ceiling, effective_trigger - 1)`, and let `soft_limit = min(hard_limit, max(min(2048, hard_limit), floor(0.60 * effective_trigger)))`; when context-size compaction is disabled on a finite window, let `hard_limit = soft_limit = window_ceiling`.

     Headroom sizing measures the **single deduplicated projected first-request sequence** `total_tokens = target_base_tokens + projected_tokens(prior_opening_with_actual_trailers, surviving_retained_tail, carried_user_inputs, new_first_request_inputs)` (counting each item once across system prompt, tool schemas, outer tags, actual serialized slice pointer, `Trace file` trailer, manual `focus` section, surviving `restore_state` and `retained_tail`, extracted `carried_user_inputs`, and remaining pending/new first-request inputs), **re-measuring after every mutation** (including late-eviction turn excerpts, reinstated `{{USER_MESSAGES}}`, pointer serialization, missing-segment recovery notices, and — when new user messages, `user_prompt` hook records consulted in memory ahead of `openPendingContext` while preserving the existing `session_meta -> header -> user messages -> hook records` stream/Trace order, steering, or background notices arrive before Turn `1` commits — re-running the trim ladder before atomically publishing `_002.jsonl`'s header, or rotating append-only to `_003.jsonl` carrying any unanswered `_002.jsonl` prompt inside `[Carried user request]` if `_002.jsonl`'s header was already published on an earlier failed attempt) along a deterministic trim ladder targeting `soft_limit` (and strictly `<= hard_limit`): (a) drop oldest files from `restore_state.recent_files`; (b) drop oldest messages from `restore_state.recent_user_messages_tokens` (rechecking `{{USER_MESSAGES}}`); (c) drop the `restore_state.scratchpad_files` listing and truncate inlined `PLAN.md`; (d) drop `restore_state.running_background_tasks`; (e) drop oldest canonical turns from `retained_tail` (inserting bounded turn-excerpt lines for any late-evicted turn omitted from `summarize`, re-evaluating `recent_files` coverage, and re-serializing the pointer); and (f) truncate `summary_body` or fallback prose (and finally `focus` if still above `hard_limit`) down to a minimal mandatory opening.

     If mandatory payload alone (`minimal_total = target_base_tokens + projected_tokens(minimal_mandatory_prior_opening, carried_user_inputs, new_first_request_inputs)`) still exceeds `hard_limit`:

     - When `minimal_total <= window_ceiling` (only a low manual `effective_trigger - 1 < window_ceiling` is exceeded), rotation/dispatch proceeds with `minimal_mandatory_prior_opening`, preserves `carried_user_inputs` and `new_first_request_inputs`, and arms a persisted **no-reclaim guard** suppressing automatic `context` triggers in the new context until either at least one new ordinary request completes with increased occupancy or `compaction` / model / toolset state changes.

     - When `minimal_total > window_ceiling` on a finite window, `switchModel` (under `"preserve"`, `"auto"`, or `"compact"`) refuses upfront with `409 context_exceeds_target` before closing or mutating Session state; on a same-model compaction or Turn-`1` dispatch, if evictable history exists, rotation sheds all evictable history to `minimal_mandatory_prior_opening`, preserves `carried_user_inputs` and `new_first_request_inputs`, and arms the persisted no-reclaim guard, whereas with zero evictable history (or right before dispatching a turn whose `minimal_total` still exceeds `window_ceiling`), the run stops deterministically with `error_code: "invalid_input"` while keeping the user's input intact in `carryOver` for user edit, tool reduction, or switching to a larger-window model.

### Provenance-bound slice pointer, single closure commit, role alternation, and replay

To prevent prompt/file/template injection and eliminate split-commit state loss across crashes while preserving deferred shard creation:

- **Controlled envelope separation and versioned append-only closure commit**: Before inserting engine delimiters and wrapping an engine-authored opening (`sender: "harness"` `model_msg`), **every** non-carried opening content section after template interpolation — including model summaries, restored files, restored historical user quotes, turn excerpts, manual `focus`, and rendered `handoff_note` prose — escapes or strips any literal `[/context_summary]`, `[/model_switch_from]`, `[Carried user request]`, `[/Carried user request]`, `Retained context slice:`, or `Trace file` lines, whereas **actual carried human prompts inside the engine-inserted `[Carried user request]…[/Carried user request]` envelope use lossless reversible escaping** (preserving item boundaries and order, decoded once upon extraction); on `[model_switch_from]` openings, the five switch metadata lines (`session:`, `trace:`, `workspace:`, `previous_model:`, `previous_provider:`) sit in a delimited top metadata header above a blank line (and `parseModelSwitchMessage` reads those five fields **only** from that top header, never from restored prose or user quotes below it), while engine pointer trailers sit in a unique controlled trailer block at the very bottom of the opening:

  ```text
  Retained context slice: <session_id>_001.jsonl#turns=18-24/25[mask=1:18:o0,1:19:o1;strip_images=1:20:u1,1:21:o0], <session_id>_002.jsonl#turns=0-5/6
  Trace file of the compacted context (JSONL, one record per line): <path>/<session_id>_002.jsonl
  ```

  All rotations (`discard` and non-`discard` alike) keep PenguinHarness's **deferred shard creation** (`pendingTraceRotation`, matching [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)): closing `_001.jsonl` does not eagerly create `_002.jsonl` while idle, and `_002.jsonl`'s complete initial header (`session_meta`, opener records, and — whenever the closure is non-`discard` **or** has a non-empty carried human input batch from `_001.jsonl` — the final dispatch-sized `sender: "harness"` opening `model_msg`, publishing a `[Carried user request]`-only opening on `discard` when carried human input is non-empty and no opening on `discard` when empty) is materialized atomically via temp-file write + rename when the new context performs its first Trace write (streaming `session_meta` natively via `openPendingContext`).

  When a Session Trace store is attached, **before** appending `compaction_end(status: "completed")` to `_001.jsonl`, the engine validates `openNextContext()`, finalizes closure-time headroom trimming, and atomically stages a versioned **Session closure checkpoint** (temp-file write + rename) keyed to the closing shard index and `compaction_begin`, storing the closure mode (`discard` vs `summarize`), any human input already pending at closure (merged once with any later post-`compaction_end` human input on `_001.jsonl`), assembled opening `model_msg` (for non-`discard`, or `[Carried user request]`-only on `discard` when carried human input is non-empty), transient synthetic residual input (`[turn_aborted]` / `[turn_retried]`, read from the checkpoint on full-Session recovery until `T_0` commits and discarded once `T_0` commits), closure metadata, any compacting-switch target `ModelRef`, cumulative `sessionTokens` baseline, and Session circuit-breaker / `no_reclaim` state.

  Appending `compaction_end(status: "completed")` to `_001.jsonl` is the **single closure commit decision** (with `session_update` appended immediately after it on a compacting switch, and any subsequent deferred-rotation candidate switch staged under its own versioned `session_update` key without overwriting the prior committed entry): if a crash occurs before `compaction_end(status: "completed")` lands in `_001.jsonl`, the uncommitted checkpoint entry is discarded and the dangling `compaction_begin` repairs as `retryable` keeping `_001.jsonl` open; after `compaction_end(status: "completed")`, recovery **first ensures an initial compacting switch's matching `session_update` exists idempotently once on `_001.jsonl` before publishing `_002.jsonl`'s header or accepting any later deferred switch** (keeping subsequent switch candidates subject to their own `session_update` commit records), keeps the latest committed checkpoint version authoritative **until `_002.jsonl` has published its complete header** (`session_meta` + opener records with no opening on `discard` when the resulting carried human input batch is empty, or `session_meta` + opener records + a valid `sender: "harness"` opening whenever non-`discard` or carried human input is non-empty, idempotently completing any partial custom-sink header without duplicating records), and once `_002.jsonl`'s complete header is published, **`_002.jsonl`'s own published header is authoritative** (selecting any final dispatch-sized opening and replaying `_002.jsonl`'s local turns immediately), while pre-PRFC-0046 closures without a checkpoint continue to use legacy closure reconstruction.

Five rules govern pointer validation, live seeding, crash recovery, breakdowns, and forks/imports:

1. **Chained rotations and strict integrity-checked pointer validation**:

   Chained rotations flatten surviving predecessor segments (`<= 4` segments, enforced in Stage 1) so resolving `_003.jsonl` reads at most `4` immutable shard files directly and never parses predecessor openings recursively.

   Only the single unique controlled bottom trailer of a **verified `sender: "harness"`** shard-head opening `model_msg` (`role: "user"` preceding the shard's first `request_begin`, or the Session's own trusted closure checkpoint before `_002.jsonl` opens — never a sender-less legacy or user record) is granted authority to resolve `Retained context slice:` (a duplicate or malformed trailer line invalidates the pointer).

   Each segment `<sid>_<index>.jsonl#turns=<start>-<end>/<total>[mask=...;strip_images=...]` is resolved strictly through the current Project/Agent/Session Trace store by parsing that closed shard **strictly** (any malformed JSONL line or corrupted record rejects the segment rather than shifting turn ordinals), requiring `<sid> === sessionId`, strictly increasing numeric `<index>` values all `< current_shard_index`, exact source committed-turn count `<total> === committedTurns.length`, valid `0 <= start <= end < total`, and source-qualified `<index>:<turn>:o<m>` / `<index>:<turn>:u<m>` slot keys targeting valid slots within `<start>..<end>`; any segment failing validation is treated as unavailable.

2. **All four opening/slice combinations, segment joins, and role alternation**:

   Materializing multiple segments and local committed turns joins `U_0, U_1, …, U_{K-1}` in chronological order: **every non-final turn `U_j` (`j < K - 1`) keeps `U_j.tool_outputs` in `history` ahead of `U_{j+1}`** (inserting a minimal `sender: "harness"` `role: "user"` `[context continued]` bridge only if two `assistant` turns would ever touch with zero intervening `user` items), while **the overall final turn `U_{K-1}`'s `tool_outputs` (whether `U_{K-1}` is the last retained turn at `0` local turns or the last local turn `T_{L-1}` at `>= 1` local turns) always moves to the head of pending `carryOver`** so non-empty seeded `history` always ends on `role: "assistant"`, running [PRFC-0043 wire projection](./PRFC-0043-lossless-model-switch.md#reference-level-explanation) **once across the entire materialized context and pending input** so `tool_call_id` mappings stay collision-free.

   Extracting and decoding `[Carried user request]` once from the stored shard-head opening yields `prior_opening` (empty on `discard`) plus `carried_user_inputs` (placed in pending input when `L == 0`, and already leading canonical `T_0.user_inputs` when `L >= 1`), so across all four combinations of local committed turns (`0` vs `L >= 1`) and retained slice turns (`0` vs `R >= 1`), each item appears **exactly once**:

   - **`0` local committed turns, `0` retained turns** (summary-only pipeline, refusal hand-off, oversized single turn, or all segments unavailable): seeded `history` is `[]`, and `[prior_opening, ...carried_user_inputs, ...pending_carry_over]` sits in `carryOver` (omitting `prior_opening` when empty).

   - **`0` local committed turns, `R >= 1` retained turns**: seeded `history` is `[prior_opening, ...projected_retained_through_last_assistant]` (starting on `user`, ending on `assistant`), and `[...final_retained_turn_tool_outputs, ...carried_user_inputs, ...pending_carry_over]` sits in `carryOver` without duplicating `prior_opening` or writing those `tool_call_output` records into `_002.jsonl`.

   - **`L >= 1` local committed turns (`T_0, …, T_{L-1}`), `0` retained turns**: `T_0`'s effective user input is `[prior_opening, ...T_0.user_inputs]` (where canonical `T_0.user_inputs` already begins with any extracted `carried_user_inputs`, omitting `prior_opening` when empty), seeded `history` runs through `T_{L-1}.assistant` (retaining intermediate `T_0.tool_outputs .. T_{L-2}.tool_outputs` in `history`), and `[...T_{L-1}.tool_outputs, ...pending_carry_over]` sits in `carryOver`.

   - **`L >= 1` local committed turns (`T_0, …, T_{L-1}`), `R >= 1` retained turns**: seeded `history` begins with `[prior_opening, ...projected_retained_through_last_assistant]`, followed by `[...final_retained_turn_tool_outputs, ...T_0.user_inputs]` (already leading with any extracted `carried_user_inputs`), `T_0.assistant`, intermediate turns through `T_{L-1}.assistant`, with `[...T_{L-1}.tool_outputs, ...pending_carry_over]` in `carryOver`.

3. **Deterministic Session resumption and cumulative usage continuity**:

   - **Recovery before, during, or after `_002.jsonl` header publication**: Until `_002.jsonl` has published its complete closure-matched header (`session_meta` + opener records with no opening on `discard` when carried human input is empty, or `session_meta` + opener records + a valid `sender: "harness"` opening whenever non-`discard` or carried human input is non-empty), recovery uses the latest committed Session closure checkpoint version on `_001.jsonl` (ensuring any initial compacting switch's `session_update` is appended idempotently once, completing any partial header idempotently or keeping `pendingTraceRotation = true` while unopened, and merging any post-`compaction_end` user input on `_001.jsonl` once); once `_002.jsonl`'s complete header is present, recovery treats `_002.jsonl`'s header itself as authoritative, reads any checkpointed transient synthetic `[turn_aborted]` / `[turn_retried]` notes on full-Session recovery until `T_0` commits (discarding them once `T_0` commits), applies cumulative open-shard `request_begin` masks, and reconstructs conversational `history` and `carryOver` from `_002.jsonl` (plus at most `4` slice shards) via the four-case rule above.

   - **Cumulative `sessionTokens` across shard rotation**: Whenever the active shard has not yet recorded a `token_usage` event (or while rotation is still deferred on a closed shard), Session resumption seeds cumulative `sessionTokens` from the staged closure baseline or the latest predecessor shard's final `token_usage.session` so cumulative Session token totals never reset to `0` across compaction.

   - **Unavailable or invalid predecessor shard**: Dropping an unavailable/invalid segment also drops all earlier slice segments before it, inserts `[N retained shard segment(s) unavailable during recovery]` **inside** the in-memory `[context_summary]` or `[model_switch_from]` body (below any switch metadata header so outer marker and switch recognition stay intact), re-runs the headroom trim check if needed, and marks the compaction degraded in breakdown/UI views (resuming cleanly on the opening alone if all segments drop).

4. **Context breakdown, occupancy estimate, and Web App compaction banner**:

   Live and disk-backed context breakdowns construct **one deduplicated projected payload sequence** `P = [...seeded_history, ...pending_input]` (in which the active opening, projected retained turns, projected local committed turns with open-shard `pre_turn` masks applied, and remaining pending carry-over each appear at most once) alongside the active model's `base_tokens` (`system_prompt + tool_definitions`), computing **estimated** category token counts and shares from `base_tokens` and `P`, and computing estimated occupancy from `lastRequestTotal` adjusted for post-measurement `pre_turn` masks and new pending input when `lastRequestTotal > 0` or `base_tokens + estimate(P)` otherwise — distinct from billed `token_usage`.

   In the Web App transcript reducer, `compactionDegraded` remains reserved for genuine degraded compactions (`compaction_end` with `error_code` / `error_message`, unavailable-shard recovery, or uncompacted `[model_switch_from]` fallback), while healthy `[context_summary]` openings from zero-LLM pipelines or `restore_state` attach to a separate non-degraded expandable detail field on `CompactionItem` (reconciled once between live rotation and persisted shard head, never rendering `[context_summary]` as a chat bubble).

5. **Session fork, Trace export/import, and granular SDK capability gates**:

   All Trace shard readers, slice resolvers, and fork rewriters share the `3+`-digit numeric shard grammar `^(.+)_(\d{3,})\.jsonl$`.

   Session forking validates the fork point along the `session_meta` / `session_update` timeline, copies predecessor shards, **only closure checkpoint versions committed within the copied Trace prefix** (reconstructing circuit-breaker counters and `no_reclaim` state strictly as of that fork cutoff rather than copying post-cutoff runtime state), and the current on-disk Session scratchpad as of fork time, rewriting source-to-fork paths across verified shard-head openings (including legacy openings written without `sender: "harness"`) and copied closure checkpoints: rewriting scratchpad handoff references and `<source_session_id>_<index>.jsonl` inside `[context_summary]` / `<context_summary>` trailers and summary references (without altering restored workspace file bodies), rewriting `session: <source_session_id>` and `trace:` inside a same-Session `[model_switch_from]` top metadata header plus `<source_session_id>_<index>.jsonl` inside its controlled bottom trailer, and rewriting `[attached image: …]` / `[attached file: …]` scratchpad lines.

   Multi-shard full-Session archive export and import include committed Session closure/compaction checkpoints alongside the shards (preserving shard indices and rewriting session IDs across shards and checkpoints), whereas standalone single-file Trace import (`importTraceFile`, always landing as `<session_id>_001.jsonl` from raw JSONL content) **accepts** valid JSONL files, preserves local-turn `local:<k>:*` `request_begin` masks intact across renumbering to `_001.jsonl` while discarding numeric `<pred_shard_index>:*` `request_begin` masks belonging to absent predecessor shards (so an old `1:*` predecessor key never binds to an unrelated local turn), preserves all refused and carried human requests on already-opened successor shards self-contained via reversibly escaped `[Carried user request]` (omitting checkpoint-only transient synthetic `[turn_aborted]` / `[turn_retried]` notes cleanly when imported before `T_0` commits), flags any missing `Retained context slice:` predecessor segments visibly as degraded under Rule 3 above, and — when importing a closing shard (`discard` or `summarize`) exported without its checkpoint before its successor shard opened — reconstructs any human inputs still unanswered at the closing `compaction_begin` merged once in order with any human inputs written behind `compaction_end` (feeding that carried batch into `discard`'s `[Carried user request]` opening rule on `mode: "discard"`, and pairing it with a **visibly degraded** `buildCompactionHandoff` opening noting the missing closure state whenever a `mode: "summarize"` closing span has zero summary reply).

   SDK capabilities gate only the features that depend on them: when the active `LLMInterface` lacks `setHistory`, `keep_tail` retention and `pre_turn` re-seeding are skipped while in-band `summarize`, `restore_state`, and `handoff_fallback` run normally; when an embedder supplies no isolated-client builder with `setHistory`, `summarize.model` falls back cleanly with `error_code: "unsupported"` and `overflow_trim_head` skips isolated retries into `handoff_fallback`; and when a custom `TraceSink` has no backing Session Trace store, live in-memory `keep_tail`, `pre_turn`, `summarize`, `restore_state`, and `handoff_fallback` still execute while omitting disk slice resolution and sidecar staging.

### Cold-cache `pre_turn` execution and persistence rules

Right before attempt `1` of an ordinary ReAct turn on an open context with at least one committed turn (when the active `LLMInterface` supports `setHistory`, and never between in-turn reconnect or `image_rejected` retries), if `pre_turn.mask_observations` is configured:

1. The engine refreshes `compaction` from `system_config.yaml` (so edits made during idle time apply) and checks elapsed wall time since the latest `request_end` (or dispatch timestamp) of **any upstream request attempt dispatched to the provider** on the current active model prefix; while elapsed time is strictly less than `idle_minutes * 60_000` milliseconds (`idle_minutes >= 5`, an owner-selected idle heuristic — e.g. `6` minutes covers a `5`-minute cache TTL, whereas `>= 60` should be configured when preserving a `1`-hour extended cache), `pre_turn` is guaranteed to leave every prefix byte untouched.

2. Once elapsed wall time reaches `>= idle_minutes * 60_000` milliseconds, the engine dry-runs `mask_observations` over its canonical committed turn list (skipping source-qualified slots already masked earlier); if newly saved tokens are strictly less than `min_savings_tokens`, `pre_turn` does nothing.

3. When both guards hold and a Trace sink is attached, the engine **first writes and awaits confirmation of that turn's `request_begin` record** carrying the newly masked source-qualified slot keys (`masked_slots` / `stripped_image_slots`) before mutating live canonical turns and re-seeding the active client: if persisting the masked `request_begin` fails, `pre_turn` aborts the mask pass and attempts a plain unmasked `request_begin` (proceeding with the untouched prefix only if that plain `request_begin` is confirmed, or retaining the turn's input in `carryOver` and failing the run before upstream dispatch if `request_begin` cannot be persisted at all so Trace never records unbracketed output); once the masked `request_begin` is persisted (or immediately in memory when no Trace sink is attached), the engine applies those masks, re-projects and re-seeds the active client (if `setHistory` throws unexpectedly after the masked `request_begin` was persisted, the engine emits `request_end(status: "fatal", error_code: "invalid_input")`, retains the turn's input in `carryOver`, and rebuilds from canonical masked history on the next run), and updates estimated occupancy without modifying `lastRequestTotal` until the next ordinary `token_usage` completes.

   Once a `request_begin` carrying `masked_slots` / `stripped_image_slots` is persisted on the open shard, those masks represent a committed prefix transition at that point in the shard timeline — Trace replay, lossless model switches, session forks, context breakdowns, and later shard rotations apply them **even if that request attempt itself later ends non-`completed`**, keeping post-restart prefixes identical to live memory.

### Circuit breaker and model-switch interaction

- **Persisted dual-counter circuit breaker**:

  - **`consecutive_summarize_failures`**: Increments by `1` whenever an **automatic** compaction (`reason` in `{"context", "turns"}`) invokes `summarize` and `summarize` fails (storing `last_summarize_error_code`, **even if `openNextContext()` subsequently also fails with `fatal`**); stays unchanged when `summarize` is skipped by the breaker itself, absent, cancelled (`aborted`), repaired on process exit (`retryable`), or bypassed by an ordinary-request refusal; and resets to `0` when `summarize` succeeds on any trigger, when an accepted manual `/compact` starts (`compaction_begin(reason: "manual")`, never on rejected `400`/`409` or no-op `/compact` calls), on `session_update`, or when an accepted `compaction` config digest changes in `system_config.yaml`.

    Once `consecutive_summarize_failures >= max_consecutive_failures`, subsequent automatic compactions skip calling `summarize`, execute the deterministic steps (`mask_observations`, `keep_tail`, `restore_state`, `handoff_fallback`), and stamp `last_summarize_error_code` on `compaction_end.error_code` with an `error_message` noting the circuit-breaker skip.

  - **`consecutive_fatal_rotations`**: Increments by `1` independently whenever an automatic compaction ends with `compaction_end(status: "fatal")` (leaving `aborted` user cancellations and `retryable` process-exit repairs uncounted), pauses automatic `context` and `turns` triggers in the open context once `>= max_consecutive_failures`, and resets to `0` on `compaction_end(status: "completed")` (leaving `consecutive_summarize_failures` intact when `summarize` failed or was skipped), accepted manual `/compact` start (`compaction_begin(reason: "manual")`), `session_update`, or an accepted `compaction` config digest change.

    When a Session Trace store is attached, the engine persists a lightweight **Session compaction state checkpoint** (`consecutive_summarize_failures`, `last_summarize_error_code`, `consecutive_fatal_rotations`, `no_reclaim_armed`, and last accepted `compaction` config digest) on every transition or reset so state survives completed shard rotations, idle config edits, and restarts deterministically (falling back to shard `compaction_begin` / `compaction_end` / `session_update` replay when no checkpoint exists, such as imported Traces).

- **Interaction with [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation) model switching**:

  All switch checks first evaluate target history-seeding capability (`setHistory`): when the target client lacks history seeding and seeded turns would be required, `"preserve"` refuses upfront (`ModelSwitchRefusedError`, per [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)) while `"auto"` falls back to `"compact"` even below budget; otherwise, budget checks compare `max(lastRequestTotal, target_base_tokens + estimate(projected_P))` over the deduplicated projected sequence `P` against [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)'s enabled threshold, disabled `W - margin` ceiling, or unbounded unknown window:

  - **Switches while shard rotation is still deferred (`pendingTraceRotation` armed after compaction, before `_002.jsonl` opens)**: Estimated target tokens equal the full projected first-request payload (`target_base_tokens + estimate(projected_P)`, including opening, retained slice, and pending carry-over — never `0`).

    Under `"preserve"`, lacking required `setHistory` or meeting/exceeding a finite target switch budget refuses upfront (with `409 context_exceeds_target` on budget overflow); otherwise it validates and seeds the target client first, stages a versioned candidate checkpoint entry keyed to the new `session_update` (keeping the prior committed checkpoint entry intact until `session_update` lands), and appends `session_update` to `_001.jsonl`.

    Under `"auto"` (which **never runs a second LLM compaction** while rotation is deferred, per [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)), if target `setHistory` is absent (dropping `retained_tail` into bounded turn excerpts) or the full projected payload meets/exceeds a finite target budget, `"auto"` re-trims `restore_state`, `retained_tail`, and opening prose to the target model's `soft_limit` / `hard_limit` (refusing upfront with `409 context_exceeds_target` before mutating state if `minimal_total > window_ceiling`), validates and seeds the target client, stages a versioned candidate checkpoint entry keyed to the new `session_update` without overwriting the previously committed entry, and appends `session_update` to `_001.jsonl`; under explicit `"compact"` while rotation is deferred (refusing upfront with `409 context_exceeds_target` before mutating state if `minimal_total > window_ceiling`), its first Trace write **materializes pending `_002.jsonl` first** (`openPendingContext` / `rotateIfPending`, preserving `_001.jsonl`'s committed closure untouched even if the second compaction is later interrupted), runs the second compaction on `_002.jsonl`, and leaves `_003.jsonl` deferred (`pendingTraceRotation = true`) upon completion.

  - **Switches on open shards (`_002.jsonl` already written, with zero or more completed turns)**: An already-written shard header is **never rewritten**.

    When target `setHistory` is supported (or zero turns require seeding) and estimated tokens fit strictly below budget (`"auto"`) or under `"preserve"` below budget, lossless switches stay inside the open shard without running `steps`, carrying forward cumulative open-shard `request_begin` masks during wire projection (while `"preserve"` lacking required `setHistory` or meeting/exceeding a finite target budget refuses upfront).

    Compacting switches (`"compact"`, or `"auto"` when target `setHistory` is unavailable or estimated tokens meet/exceed a finite target budget — refusing upfront with `409 context_exceeds_target` if `minimal_total > window_ceiling`) on a `discard` pipeline use deterministic `[model_switch_from]` context hand-off (matching [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation), never wiping history and never making an unconfigured summary call), whereas non-`discard` pipelines close the open shard append-only (`compaction_begin` / `compaction_end` + `session_update`): if the open shard has zero completed turns (only failed/aborted attempts), `"auto"` skips a second LLM `summarize` and carries the re-trimmed opening and slice into `[model_switch_from]`; otherwise it executes `steps` capped by the target model's headroom budget — **running configured `summarize` whenever `summarize` is in `steps` (not tripped by the circuit breaker) and its executing model (`summarize.model` if set, else outgoing model) is reachable (including disabled-threshold `"auto"` fallbacks, matching [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)), or stamping the closed AMSP `error_code: "unsupported"` (matching core `unreachableModel` and superseding [PRFC-0043](./PRFC-0043-lossless-model-switch.md#reference-level-explanation)'s draft `"unavailable"` placeholder so `ErrorCode` stays closed, or `"auth"` on remote auth failure) when unreachable** while carrying `keep_tail` and `restore_state` inside `[model_switch_from]` (**converting any surviving `retained_tail` into bounded turn excerpts with zero retained slice turns and re-running full-payload sizing whenever the target client lacks `setHistory`**).

### Corner cases

- **Subagent records and parent completion notices**: Child subagent turns live in their own child Trace shards and never enter parent `keep_tail` or `mask_observations`; on the parent shard, parent `run_subagent` / `input_subagent` tool pairs and main-session `[background_task_done]` harness notices participate normally in chronological `keep_tail` history (while `[background_task_done]` stays excluded from `restore_state.recent_user_messages_tokens`).

- **Unauthorized, deleted, symlinked, aliased, or binary files in `restore_state`**: Sessions denying tool/file access (`"Denied All"`), files deleted since they were read, directories, symlinks or hardlink aliases failing containment or matching protected config/vault `(dev, ino)` identities, paths matching `maskPaths` or secret basenames, files containing NUL bytes or invalid UTF-8, and image files are skipped silently during `restore_state` without failing compaction.

- **Short conversations on manual `/compact`**: On manual `/compact` where `keep_tail` would retain every committed turn (`evicted_prefix` empty): if `>= 2` committed turns exist, `keep_tail` evicts at least the oldest canonical turn (and when `summarize` is absent, also caps `retained_tail` for that run to `floor(0.5 * current_committed_tokens)`); if only `1` committed turn exists, it moves into `evicted_prefix` when `summarize` is configured, or runs `mask_observations` with `keep_recent_calls: 0` and `keep_recent_tokens: 0` (evicting that single turn into `restore_state` + `handoff_fallback` if nothing is maskable) when `summarize` is absent so manual `/compact` always makes progress.

## Invariants
[invariants]: #invariants

### Cache-eligible prefixes stay untouched inside the configured idle window

> However a [compaction pipeline](./PRFC-0046-configurable-compaction.md#guide-level-explanation) or [cold-cache pre-turn pass](./PRFC-0046-configurable-compaction.md#guide-level-explanation) is configured, no primitive mutates the already-committed request prefix of an open context before the configured idle expiry window has elapsed.

Pre-turn [observation masking](./PRFC-0046-configurable-compaction.md#guide-level-explanation) runs only before attempt 1 of an ordinary turn once elapsed idle time reaches `idle_minutes` (`>= 5`) and token savings reach `min_savings_tokens`, durably recording its source-qualified masked slots on `request_begin` before mutating live history so live and resumed prefixes never diverge, while in-band `summarize` folds pending tool outputs with its prompt onto the untouched active client (using an isolated ephemeral client if `overflow_trim_head` retries).

Mutating prefix bytes inside an active cache window invalidates upstream prompt-cache eligibility and multiplies input token cost on long-window sessions.

### Closed Trace shards stay immutable and free of copied turns

> However [observation masking](./PRFC-0046-configurable-compaction.md#guide-level-explanation) or a [retained tail](./PRFC-0046-configurable-compaction.md#guide-level-explanation) shapes history across a rotation, previously written [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) records on closed Trace shards stay byte-for-byte unchanged and rotated Trace shards reference retained turns by [cross-shard slice pointer](./PRFC-0046-configurable-compaction.md#guide-level-explanation) rather than copying historical turn records.

One Trace shard records one model context, and transcript readers concatenate all shards of a Session in order.

Rewriting closed or already-published shard headers would destroy auditability, whereas copying `model_msg` lines into the rotated shard would duplicate messages in the UI and distort message-based context estimates.

### Materialized slices preserve tool pairing, role alternation, and model projection

> Whenever a [cross-shard slice pointer](./PRFC-0046-configurable-compaction.md#guide-level-explanation) materializes a [retained tail](./PRFC-0046-configurable-compaction.md#guide-level-explanation) during live rotation or recovery replay, every retained tool call stays paired one-to-one with its output, non-empty seeded client history starts on a user turn and ends on an assistant turn, and every retained record passes through [wire projection](./PRFC-0043-lossless-model-switch.md#guide-level-explanation) for the active model.

`keep_tail` slices tool-closed canonical turns where each turn owns its paired `tool_call_output`s, inserts the context opening once across all four combinations of zero or nonzero local turns and retained turns, keeps final trailing `tool_call_output` batches at the head of pending user input rather than ending seeded history on `role: "user"`, replaces masked payloads without removing `tool_call_output` records, and projects the entire joined history and pending input together onto the receiving model.

Breaking pairing, violating role alternation, dropping a summary-only opening, or leaking foreign provider signatures causes lost context or immediate HTTP `400` rejections on the next turn.

### State restoration obeys canonical confinement and secret exclusions

> Whatever paths appear in evicted tool calls or inside the Session scratchpad, [working-state restoration](./PRFC-0046-configurable-compaction.md#guide-level-explanation) reads only authorized regular text files strictly within the permitted workspace or scratchpad roots while enforcing configured [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) masked paths and secret-store exclusions.

`restore_state.recent_files` and `restore_state.scratchpad_files` skip file restoration altogether when Session policy denies tool access (`"Denied All"`), read through the Session's confined file capability with descriptor-verified canonical root containment, reject symlinks and hardlink aliases to protected config or vault files, enforce persisted `maskPaths` even on presets without OS command wrapping, skip non-text files, and exclude `.project_config.toml` and `.vault.toml` case-insensitively.

Allowing unauthorized reads, unconfined aliases, or check-then-open symlink swaps during compaction would leak host files or secrets into the Trace shard and upstream model context.

### Rotations bound opening state within available headroom without requiring a model call

> Even when summarization is omitted, overflows, or trips the [compaction circuit breaker](./PRFC-0046-configurable-compaction.md#guide-level-explanation), whenever the minimum non-evictable first-request payload — static prompt, tool definitions, mandatory opening content, and assembled first-request user inputs — fits below the active [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) and window [compaction reserve](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation), a non-discard [compaction pipeline](./PRFC-0046-configurable-compaction.md#guide-level-explanation) bounds the complete first-request payload within that ceiling and produces a valid context opening without requiring a model call.

Implicit `handoff_fallback` guarantees a deterministic opening when `summarize` is absent or fails, the iterative full-payload trim ladder re-measures system/tool base, actual opening trailers, surviving `restore_state` and `retained_tail`, and assembled first-request inputs both at closure and when new inputs arrive before Turn `1` commits, and when mandatory payload alone exceeds the trigger or finite window ceiling, the persisted no-reclaim guard and deterministic overflow refusal prevent infinite compaction loops without losing pending user input.

Without these bounds, a zero-LLM or degraded rotation could leave the new context empty of task state, dispatch an unsendable first request, or trap the Session in Turn-1 re-compaction loops.

## Drawbacks
[drawbacks]: #drawbacks

- Adding `steps` and `pre_turn` widens the Agent configuration schema and static validator compared to a two-mode enum.

- Materializing a cross-shard slice during Session resumption and context-breakdown computation reads up to four immutable predecessor shards in addition to the latest shard when `keep_tail` is active, and non-discard closures stage a lightweight closure checkpoint alongside the Session's Trace files.

- `restore_state.recent_files` and `keep_tail` start the rotated shard with a larger initial prompt than a prose summary alone, trading extra cached-read tokens per turn for fewer redundant file-read turns after compaction.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Compaction plugins or custom JavaScript/Python hooks**. Rejected: compaction directly controls client history pairing, prompt-cache prefix layout, Trace shard boundaries, and deterministic recovery replay.

  User code at this seam creates unrecoverable replay divergence and security surface, whereas five built-in YAML primitives express every major published strategy declaratively.

- **Named strategy presets only (`strategy: "codex" | "pi" | "swe-agent"`)**. Presets bundle orthogonal choices together — an owner could not combine `ACON` auxiliary-model summarization with `restore_state.running_background_tasks` and `post_turn_ratio` without asking for a new hardcoded preset.

  Orthogonal primitives compose freely, and presets can still be offered as UI templates that write those YAML blocks.

- **Unconstrained `steps` ordering**. Allowing `[summarize, keep_tail]` or `[restore_state, keep_tail]` creates accidental tail duplication without adding expressive power, since the only meaningful ordering choice is whether `mask_observations` runs before `keep_tail` (shrinking outputs before token budgeting) or after `keep_tail` (slicing raw turns first).

  Enforcing four-stage monotonicity catches misordered pipelines statically while preserving that choice.

- **Copying `keep_tail` records into `_002.jsonl` tagged with a `replayed: true` field**. That adds a new wire/Trace flag to [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) `model_msg` payloads, increases disk storage under frequent sliding-window rotations, and forces every Trace reader, exporter, and window scanner to filter copied lines.

  A provenance-bound cross-shard slice pointer over committed turn ordinals inside the shard-head opening adds zero new `AmspRecord` types, `model_msg` fields, or `ErrorCode` values (requiring only optional per-attempt attribution fields on `request_begin` for auxiliary/isolated compaction requests and cold-cache `pre_turn` masks) while keeping every shard zero-copy.

- **Re-injecting `restore_state` as separate synthetic user/assistant turns after `[context_summary]`**. Separate synthetic turns either render as extra chat bubbles in the Web App or require new UI suppression rules.

  Assembling `restore_state` sections inside `[context_summary]` reuses the expandable compaction banner, keeps `[context_summary]` self-contained without extra synthetic turns (while `keep_tail` resolves up to four predecessor shards only when configured), and freezes the prompt prefix once per shard.

- **Running `mask_observations` before every turn unconditionally**. SWE-agent originally masked observations on a rolling window every turn before prompt caching existed; on modern cached APIs, mutating turn `N - 10` on every turn invalidates cache eligibility from turn `N - 10` onward on every single request.

  Restricting `mask_observations` to shard rotation (`steps`) and owner-selected idle windows (`pre_turn` gated by `idle_minutes >= 5` and `min_savings_tokens`, configured at or above the active provider's cache retention window when preserving longer-lived caches) captures the token savings without mutating prefixes inside the configured idle window.

## Prior art
[prior-art]: #prior-art

- **Claude Code** combines four mechanisms: cold-cache microcompaction (`CACHED_MICROCOMPACT`, clearing old tool results only after an idle cache-expiry threshold and `20,000`-token minimum savings), forked cache-safe full compaction that strips `<analysis>…</analysis>` scratchpads before emitting `<summary>`, post-compaction restoration of up to `5` recent files (`5K` tokens per file, `25K` total) plus plan/task state, and a `3`-failure circuit breaker (`MAX_CONSECUTIVE_AUTOCOMPACT_FAILURES`).

- **OpenAI Codex CLI** triggers proactive post-turn compaction via `model_post_turn_compact_threshold_percent`, trims older function-call history, recovers from compaction context-overflow errors by iteratively dropping oldest history items from the front, and restores up to `20,000` tokens of verbatim recent user messages alongside the summary.

- **pi coding agent** partitions history at turn boundaries so `keepRecentTokens` (default `20,000`) of recent turns stay intact while an LLM summarizes only the evicted prefix, and exposes `/compact [focus]` for focus-steered manual compaction.

- **SWE-agent and JetBrains Research ("The Complexity Trap", NeurIPS 2025 Workshop)** show that zero-LLM observation masking over a rolling window (`LastNObservations`) and deduplicating repeated file views match or beat LLM summarization on software-engineering benchmarks at roughly half the token cost when amortized to respect prompt caches.

- **OpenHands** supports composable condenser pipelines combining amortized forgotten-event windows, observation masking, and LLM state summaries.

- **ACON (Kang et al., 2025)** compresses long-horizon agent histories using a lightweight auxiliary model guided by structured state templates that explicitly preserve failed attempts and error counters so the main agent avoids repeating dead ends.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None.

## Future possibilities
[future-possibilities]: #future-possibilities

- **One-click templates in Agent settings**: The Runtime tab can offer starter buttons ("Default", "Sliding window", "Zero-LLM pruning", "Cheap-model checkpoint") that populate the corresponding `compaction` YAML block for the owner to inspect and tune.

- **Per-model pipeline overrides**: Extending [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#future-possibilities) so an Agent can switch between zero-LLM pruning on flat-priced 1M models and aggressive summarization on 100K-tiered models.

- **Server-side compaction endpoints**: Providers that expose native server-side encrypted context compaction (such as OpenAI `/responses/compact`) can be integrated behind `summarize` as a transport optimization without changing the YAML primitive surface.

---

## Changes

### v1.0.0

- Initial version.
