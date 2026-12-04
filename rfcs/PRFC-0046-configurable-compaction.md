# PRFC-0046 Session Compaction Policy and Triggers

[中文版](PRFC-0046-configurable-compaction.zh.md)

- Feature Name: `session-compaction-policy`
- Start Date: 2026-12-01
- Category: Harness / Agent
- Related: [PRFC-0045](./PRFC-0045-model-compaction-threshold.md) "Session Compaction Threshold", [PRFC-0024](./PRFC-0024-cli-modules.md) "CLI Modules", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0009](./PRFC-0009-sandbox.md) "Agent Sandbox"

## Summary
[summary]: #summary

This RFC defines a layered, upgrade-safe compaction policy and extensible trigger contract for PenguinHarness Sessions.

Compaction settings resolve per field across three layers — Agent override (`agent_state/system_config.yaml` `compaction`), Project default (`.project_config.toml` `[compaction]`), and built-in defaults (including the model-derived [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation)) — managed through `penguin config compaction set`, `reset`, and `show`.

Instead of exposing an ordered step-pipeline DSL, PenguinHarness owns the internal compaction pipeline and exposes a small set of flat, optional policy knobs: trigger controls (`mode`, `max_context_length`, `post_turn_ratio`, `max_session_turns`, `max_consecutive_failures`), deterministic pre-summary tool-output pruning (`prune_tool_outputs`, skipping the LLM summary call altogether when pruning brings context pressure back within the post-pruning budget), verbatim recent-turn retention (`retain_tokens`), auxiliary-model summarization (`summarize_model`), and confined working-state restoration (`restore_state`).

Custom compaction triggers attach without loading user code into the server process through sandboxed subprocess hooks (`compaction` hooks and `stop` hook `compact` directives) and `penguin session compact`, while `penguin config compaction show` and `penguin session compact --dry-run` let humans and Agents verify effective thresholds, provenance, hook verdicts, and projected token savings with zero LLM calls and zero disk writes.

## Motivation
[motivation]: #motivation

### Agent-only configuration forces repetitive per-Agent edits

Today, compaction settings live solely inside one Agent's `agent_state/system_config.yaml`.

A Project running `default_agent`, `system_agent`, and specialized coding or company Agents has no Project-level place in `.project_config.toml` or `penguin config` to set a shared compaction policy — such as routing summaries to a fast auxiliary model, compacting proactively at Task boundaries, or keeping a verbatim recent turn buffer — without editing every Agent's YAML file separately.

### Rigid step-pipeline DSLs create upgrade and replay fragility

Today's two hardcoded modes (`summarize` and `discard`) miss common workloads: coding Sessions lose recent file views, exact line numbers, and live background-process handles when every turn becomes prose, while tool-heavy loops pay for an LLM summary even when pruning stale command outputs and superseded file reads would reclaim most of the window in zero model calls.

However, exposing compaction as a user-ordered YAML step array or persisting version-specific slice-pointer trailers in Session Traces couples user configs and historical Sessions to internal engine stages.

Whenever PenguinHarness refines its compaction internals across releases, brittle pipeline schemas risk rejecting older configs, and version-specific Trace grammars risk stranding older Sessions on resume.

### Fixed built-in triggers miss workflow-specific boundaries

Built-in triggers know only token occupancy, turn count, and manual `/compact`.

Real workflows often want to compact on domain boundaries that core cannot hardcode: right after a git commit lands and test suites pass, between milestones in a long-running goal loop, or when an Agent working inside a Session finishes a noisy investigation phase and wants to shed debugging logs before editing code.

### Opaque compaction settings leave Agents unable to verify or debug triggers

Users regularly ask Agents to tune project or agent configuration on their behalf, and Agents cannot read `.project_config.toml` directly because it holds provider credentials.

Without validated CLI writers, side-effect-free inspection with provenance, and a deterministic dry-run preview against a real Session's Trace and hooks, neither a human operator nor an Agent can tell whether an override took effect, what token count will actually fire compaction on a given model, or why a custom trigger hook did or did not fire.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Named concepts

- **Compaction policy**: the flat set of optional trigger and context-shaping settings resolved per field from Agent override, Project default, and built-in defaults.

- **Project compaction defaults and Agent overrides**: the `[compaction]` table in `.project_config.toml` shared by every Agent in a Project, and the optional `compaction` mapping in an Agent's `agent_state/system_config.yaml` that overrides individual fields for that Agent alone.

- **Post-turn soft trigger**: an optional `post_turn_ratio` in `[0.5, 1.0)` evaluated only when a Task finishes naturally with no pending tool call, steering, or background notice, compacting cleanly between Tasks before the next request hits mid-Task compaction.

- **Deterministic tool-output pruning**: replacing older bulky `tool_call_output` bodies and superseded full-file reads outside a protected recent token window with compact placeholders when a compaction trigger fires — skipping LLM summarization completely when pruning alone drops projected context within the post-pruning budget.

- **Retained turn suffix**: a bounded recent sequence of complete, tool-closed turns (`retain_tokens`) fitted before summarization and carried verbatim after `[context_summary]` into the next context on the same model so active edits and diagnostics stay exact.

- **Working-state restoration**: deterministic, sandbox-confined re-injection of authorized workspace file slices, Session scratchpad plan state, and running background tasks inside `[context_summary]` with zero extra LLM calls.

- **Compaction trigger hook**: a sandboxed subprocess script in `agent_state/hooks/<pkg>/hooks.json` (under `compaction` or via `compact: true` on `stop`) that decides from Session metrics, Trace state, or workspace state whether to trigger compaction and with what `focus`.

- **Compaction dry-run preview**: a strictly side-effect-free simulation (`penguin session compact --dry-run`) that evaluates automatic checkpoint triggers, manual compaction plans, pruning savings, verbatim retention, and restored state against a Session's Trace without calling any model or mutating disk state.

### Two-layer configuration and `penguin config compaction`

Compaction configuration follows a strict per-field hierarchy:

1. **Agent override**: `compaction` in `<project>/agents/<agent_id>/agent_state/system_config.yaml`.
2. **Project default**: `[compaction]` in `<project>/.project_config.toml`.
3. **Built-in defaults**: `mode = "summarize"`, automatic model-derived [compaction threshold](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation), `max_session_turns = -1`, `max_consecutive_failures = 3`, `prune_tool_outputs = true` (`protect_recent_tokens = 40000`, `strip_old_images = false`), `retain_tokens = 0`, active-model summarization, and `restore_state = true`.

New Projects and new Agents omit `[compaction]` and `compaction` overrides on disk, so untouched installations inherit future engine improvements automatically without migration.

In `.project_config.toml`, Project-wide policy sits in `[compaction]`:

```toml
[compaction]
post_turn_ratio = 0.85
retain_tokens = 16000
summarize_model = { provider = "anthropic", model_id = "claude-haiku-4-5" }

[compaction.prune_tool_outputs]
enabled = true
protect_recent_tokens = 40000
strip_old_images = true

[compaction.restore_state]
recent_files = true
scratchpad_plan = true
background_tasks = true
```

Because `.project_config.toml` is mode `0600` and read-only inside confined workspaces, `penguin config compaction` manages both layers safely from the CLI (routing through the running server's scoped config API when connected so in-Session Agents under Workspace Write sandboxes can update authorized settings without direct `.project_config.toml` access, or editing local files under `--root` when offline):

```bash
# Configure Project-wide compaction policy (targets caller's Project or default_project)
penguin config compaction set \
  --post-turn-ratio 0.85 \
  --retain-tokens 16000 \
  --protect-recent-tokens 40000 \
  --strip-old-images \
  --summarize-provider anthropic \
  --summarize-model-id claude-haiku-4-5

# Override one knob for a specific Agent (or opt an Agent back into "auto" threshold)
penguin config compaction set --agent-id reviewer --retain-tokens 32000 --max-context-length auto

# Clear a single field on an Agent (reverting to Project inheritance) or reset a layer
penguin config compaction set --agent-id reviewer --clear-retain-tokens
penguin config compaction reset --agent-id reviewer
penguin config compaction reset
```

`--project-id <id>` resolves from the explicit flag, then `PENGUIN_PROJECT_ID`, then `default_project`; by contrast, `--agent-id` never falls back to `PENGUIN_AGENT_ID` implicitly on `penguin config compaction`, so commands without `--agent-id` always target the Project.

### Declarative policy knobs and fixed engine pipeline

Users and Agents configure *what* policy goals hold rather than ordering pipeline steps:

- **Triggers and circuit breaker**:
  - `mode`: `"summarize"` (default) or `"discard"` (drops history cleanly at a Task boundary).
  - `max_context_length`: optional integer or `"auto"`, extending [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#guide-level-explanation) for two-layer inheritance (omitted = inherit parent layer, defaulting to automatic; `"auto"` = explicit automatic derivation from the model's context window overriding a Project manual number; positive integer = manual token threshold capped at window minus reserve; `-1` or legacy `<= 0` = disable size trigger).
  - `post_turn_ratio`: optional float in `[0.5, 1.0)`. When a Task completes naturally with no pending tool calls, steering, or background notices, compaction fires once `lastRequestTotal >= floor(compaction_threshold * post_turn_ratio)`.
  - `max_session_turns`: optional positive integer (`-1` or omitted = unlimited).
  - `max_consecutive_failures`: positive integer (default `3`), tripping a circuit breaker after consecutive automatic summarization failures so a broken summarizer falls back deterministically instead of retrying on every turn.

- **Context shaping (when `mode = "summarize"`)**:
  - `prune_tool_outputs`: boolean (default `true`) or `{ enabled?, protect_recent_tokens?, strip_old_images? }`.
  - `retain_tokens`: non-negative integer (default `0`), keeping recent complete tool-closed turns verbatim up to the fitted token budget.
  - `summarize_model`: optional `{ provider, model_id }` paired reference to a configured model in `.project_config.toml` `[[models]]` (when set to a missing, uncredentialed, or failing entry, surfaces a warning and falls back to the Session's active model; omitted uses the active model without warning).
  - `restore_state`: boolean (default `true`) or `{ recent_files?, scratchpad_plan?, background_tasks? }`.

PenguinHarness executes one fixed, cache-preserving internal pipeline whenever a `summarize` compaction runs:

1. **Ordinary turns never mutate committed prefixes**: While below trigger thresholds, tool outputs stay untouched in memory so every turn keeps its cache-eligible prefix byte-for-byte stable.
2. **Deterministic pruning before LLM summarization**: Once a compaction trigger fires, the engine evaluates `prune_tool_outputs` over older oversized tool outputs and superseded `read_file` views outside the protected recent window. On an automatic context-pressure trigger, if deterministic pruning alone brings projected context occupancy within the engine's post-pruning budget (leaving hysteresis headroom below the active trigger, `75%` by default), PenguinHarness rotates into the new context with the pruned turns and `restore_state` directly, **skipping the LLM summarization call completely**.
3. **Upfront tail fitting and summarization**: When summarization is needed (or requested via manual `/compact` or a focused hook), the engine first selects and protects the verbatim `retain_tokens` turn suffix that fits within the post-compaction headroom budget, summarizes the remaining evicted prefix (in-band on the warm active prefix by default, or on an isolated `summarize_model` client), and falls back to the deterministic hand-off note if summarization fails or is skipped by the circuit breaker.
4. **Working-state restoration and headroom bounding**: The engine attaches `restore_state` sections inside `[context_summary]` and bounds the opening payload below the target capacity.

### Custom compaction triggers via hooks and CLI

Following the separation in `dsh` between *when to trigger* and *how to compact*, custom trigger logic lives outside core engine state in two places:

1. **Sandboxed `compaction` and `stop` hook scripts (`agent_state/hooks/<pkg>/hooks.json`)**:

   A hook package can declare `compaction` commands consulted at turn and Task checkpoints alongside `stop`, `pre_tool_use`, and `user_prompt`:

   ```json
   {
     "name": "commit-compact",
     "description": "Compact after a git commit when context exceeds 60% of threshold",
     "version": "2026.12.02.1",
     "compaction": [{ "command": "check.mjs", "timeout": 10 }],
     "stop": [],
     "pre_tool_use": [],
     "user_prompt": []
   }
   ```

   ```js
   // agent_state/hooks/commit-compact/check.mjs
   import fs from "node:fs";

   const input = JSON.parse(fs.readFileSync(0, "utf8"));
   if (
     input.phase === "task_end" &&
     input.compaction_threshold > 0 &&
     input.context_tokens >= 0.6 * input.compaction_threshold &&
     fs.existsSync(`${input.scratchpad_dir}/COMMIT_LANDED`)
   ) {
     if (!input.dry_run) fs.unlinkSync(`${input.scratchpad_dir}/COMMIT_LANDED`);
     process.stdout.write(
       JSON.stringify({
         decision: "compact",
         focus: "Keep committed file paths and remaining PLAN.md items; drop build logs.",
         reason: "git commit milestone reached above 60% threshold",
       }) + "\n",
     );
   }
   ```

   Existing `stop` hooks also receive the same context metrics on `stdin` and may return `compact: true` (plus optional `compact_focus`) alongside `decision: "continue" | "stop"` so goal or milestone loops can compact between rounds before injecting the next round's prompt.

2. **On-demand CLI and in-Session Agent trigger (`penguin session compact`)**:

   ```bash
   # Inside an Agent's exec_command shell (uses PENGUIN_SESSION_ID automatically)
   penguin session compact --focus "Keep verified API schema; drop exploratory grep logs"

   # From an operator terminal targeting a Session by short ID
   penguin session compact 402a2e24 --focus "Preserve failing test names and stack traces"
   ```

   When the target Session is idle with compactable turns, `penguin session compact` runs compaction immediately (preserving `409` refusals when empty or freshly compacted); when a Task is running on that Session, the server queues the compaction for the end of the current turn checkpoint instead of failing with `409`.

### Self-verification and debugging with `show` and `--dry-run`

Two side-effect-free commands close the configuration and debugging loop for both humans and Agents:

1. **`penguin config compaction show`** prints effective merged values with per-field provenance (`(default)`, `(project)`, `(agent)`), resolved model thresholds, installed trigger hooks, and any config warnings:

   ```text
   $ penguin config compaction show --agent-id reviewer --provider anthropic --model-id claude-sonnet-4-5
   target: project default_project, agent reviewer
   model: (provider=anthropic, model_id=claude-sonnet-4-5)  window=200,000
   compaction_threshold: 175,000 tokens (automatic)
   post_turn_threshold:  148,750 tokens (ratio 0.85)

   mode:                     summarize (default)
   max_context_length:       automatic (agent)
   post_turn_ratio:          0.85 (project)
   max_session_turns:        -1 (default)
   max_consecutive_failures: 3 (default)
   prune_tool_outputs:       enabled=true (default), protect_recent_tokens=40,000 (project), strip_old_images=true (project)
   retain_tokens:            32,000 (agent)
   summarize_model:          (provider=anthropic, model_id=claude-haiku-4-5) (project)
   restore_state:            recent_files=true (default), scratchpad_plan=true (default), background_tasks=true (default)
   hooks (enabled):          compaction=[commit-compact/check.mjs], stop=[goal/stop.mjs]
   warnings:                 none
   ```

2. **`penguin session compact --dry-run`** reports both the **automatic checkpoint verdict** and the **manual `penguin session compact` plan** separately, running `compaction` hooks only under a `read-only`, `closed-temp`, no-network sandbox confinement profile with zero LLM calls and zero disk writes:

   ```text
   $ penguin session compact --dry-run 402a2e24
   session: 402a2e24 (idle, shard _001.jsonl, 18 completed turns, approval=allow-all)
   occupancy: 154,200 / 175,000 tokens (88.1% of compaction_threshold; post_turn_threshold 148,750)
   automatic_checkpoint:
     context:        not_triggered (20,800 tokens remaining)
     post_turn:      would_fire at task_end (154,200 >= 148,750)
     turns:          disabled
     circuit_breaker: ok (0 / 3 consecutive summarize failures)
     compaction_hooks: skipped_by_priority (post_turn already fires; commit-compact read-only check: skip, 14ms)
     stop_hooks:     goal/stop.mjs configured (evaluated at task_end, not executed in dry-run)
     auto_outcome:   prune_tool_outputs saves ~61,400 tokens -> 92,800 <= 111,562 (75% of 148,750) -> skips LLM summary
   manual_compact_plan (mode=summarize):
     retain_tokens:  turns 14..17 kept verbatim (~28,400 / 32,000 tokens)
     summarize:      turns 0..13 (~125,800 tokens, pruned to ~64,400) via (provider=anthropic, model_id=claude-haiku-4-5) [estimate]
     restore_state:  scratchpad PLAN.md (620 tokens), background_tasks=1 (exec_command proc_3)
   ```

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Configuration layering, lenient runtime parsing, and live reload

1. **Per-field inheritance and shorthands**:
   - Both `.project_config.toml` `[compaction]` and `agent_state/system_config.yaml` `compaction` share one field vocabulary: `mode`, `max_context_length`, `post_turn_ratio`, `max_session_turns`, `max_consecutive_failures`, `prune_tool_outputs`, `retain_tokens`, `summarize_model`, and `restore_state` (while `system_config.yaml` continues to accept optional Agent-specific `prompt`, `max_rounds`, `reminder`, and `handoff_note` overrides).
   - Boolean shorthands normalize before sub-field merging: `prune_tool_outputs = true | false` normalizes to `{ enabled: true | false }`, and `restore_state = true | false` normalizes to `{ recent_files: b, scratchpad_plan: b, background_tasks: b }`. Sub-fields of `prune_tool_outputs` (`enabled`, `protect_recent_tokens`, `strip_old_images`) and `restore_state` (`recent_files`, `scratchpad_plan`, `background_tasks`) resolve independently from Agent override to Project default to built-in defaults.
   - `max_context_length` distinguishes inheritance (`undefined`, deleted via `--clear-max-context-length` or `null` in `PUT` patches) from explicit `"auto"` (forcing [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) automatic derivation even when the Project sets a manual integer), positive manual integers, and disabled values (`-1`, with any legacy on-disk integer `<= 0` preserved as disabled rather than dropped). When a Project sets a manual `max_context_length`, the Agent UI and context-panel dialog distinguish "Inherit Project" from explicit "Automatic".
   - `summarize_model` is an atomic `{ provider, model_id }` `ModelRef`: both non-empty strings are supplied together, and an Agent override replaces the pair as a whole.

2. **Existing installations and `Update kernel` alignment**:
   - `defaultProjectConfig()` omits `[compaction]`, and `defaultSystemConfig()` omits `compaction` on newly created Agents so Project settings apply immediately.
   - Matching the whole-tab rule in [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation), `kernel_version` advances so **Update kernel** explicitly deletes the legacy seeded `compaction` block when an Agent's Runtime tab as a whole still matches a recorded historical seed, and leaves the entire Runtime tab untouched when customized by the owner; owners who customized `prompt` or `handoff_note` can clear individual scalar overrides with `penguin config compaction set --agent-id <id> --clear-<field>`.

3. **Strict write-time validation versus lenient, read-only runtime parsing**:
   - **Write path (`penguin config compaction set` and HTTP config endpoints)**: validates types, ranges (`post_turn_ratio` finite in `[0.5, 1.0)`, `max_context_length` `"auto"` or positive integer or `-1`, `max_session_turns` positive integer or `-1`, `max_consecutive_failures` integer `>= 1`, `protect_recent_tokens` and `retain_tokens` integers `>= 0`, paired `summarize_model`), and unknown keys upfront, returning `HTTP 400` or exiting `1` before writing.
   - **Read path (runtime loaders, `show`, and `--dry-run`)**: parses `[compaction]` and `compaction` tolerantly per field, ignoring unknown, renamed, or deprecated keys with a surfaced warning rather than failing load, preserving legacy `max_context_length <= 0` as disabled, and clamping or dropping invalid scalar types safely with a warning. Read-only inspection (`show` and `--dry-run`) uses a pure non-mutating parse path that never triggers write-back migrations on `.project_config.toml` and never exposes `api_key` values.

4. **Live reload across both layers**:
   - At every post-request checkpoint and manual compaction entry, the Session refreshes its resolved policy when either `.project_config.toml`, `agent_state/system_config.yaml`, or the active `(provider, model_id)` entry's `context_window` changes; if a concurrent hand-edit leaves invalid TOML or YAML syntax on disk, the Session logs one warning and keeps the last valid policy in force.

### Trigger evaluation, circuit breaker, and hook execution

At the end of each completed ordinary main-session turn (once tool calls settle), when the active context has `sessionTurns >= 1`, triggers evaluate in priority order:

1. **Queued on-demand compaction (`reason: "manual"`)**: a pending `penguin session compact` request queued during the running Task fires first with its supplied `focus`.
2. **Hard context threshold (`reason: "context"`)**: `lastRequestTotal >= compaction_threshold` when context-size compaction is enabled.
3. **Post-turn soft threshold (`reason: "context"`)**: evaluated **only** at a natural Task boundary (zero `tool_call`s on the completed turn, empty steering queue, and zero pending background notices); fires when `post_turn_ratio` is set, context-size compaction is enabled, and `lastRequestTotal >= max(1, floor(compaction_threshold * post_turn_ratio))`. Steering or background notices arriving during rotation drain on the new shard so the Task continues without interruption.
4. **Turn-count threshold (`reason: "turns"`)**: `sessionTurns >= max_session_turns` when `max_session_turns > 0`.
5. **Custom `compaction` trigger hooks (`reason: "hook"`)**: consulted only when none of triggers 1–4 fired, `hooks.enabled` is not `false`, and the Session is not a child subagent (`subagentDepth === 0` and `session_meta.source !== "subagent"`, so resumed child Sessions are excluded too):
   - Installed `compaction` script entries in `agent_state/hooks/<pkg>/hooks.json` execute as subprocesses via `runHookScript` under the Session's active [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) `SpawnConfiner` and manifest `timeout` (default `60s`; SDK embedders may also supply host callbacks via `SessionConfig.hooks.compaction`), receiving `{ hook: "compaction", session_id, trace_path, scratchpad_dir, phase: "turn_end" | "task_end", context_tokens, compaction_threshold, context_window, session_turns }`.
   - Empty stdout, `{}`, or `{ decision: "skip" }` writes no Trace event. The first `{ decision: "compact", focus?, reason?, output? }` writes one `hook` event (`hook: "compaction"`, `decision: "compact"`) and triggers compaction with `reason: "hook"` and normalized `focus` (`<= 4,000` UTF-16 code units; ignored in `discard` mode). Any non-zero exit, invalid JSON, sandbox refusal, or timeout records a failed `hook` event and leaves the Session running.
6. **`stop` hook `compact` composition (`reason: "hook"`)**: at Task end, `stop` hooks additionally receive `scratchpad_dir`, `context_tokens`, `compaction_threshold`, `context_window`, and `session_turns` on `stdin`, and `StopHookResult` accepts optional `compact?: boolean` and `compact_focus?: string`. When a `stop` hook returns `compact: true` with `sessionTurns >= 1` (and no user abort), the Session compacts after recording the `stop` hook events and **before** delivering any winning `continue` prompt into the rotated context.
7. **`discard` Task-boundary rule, zero-turn loop guard, and dual circuit breaker**:
   - Whenever resolved `mode` is `"discard"`, **every** trigger (including `turns`, queued `penguin session compact`, and `compaction` hooks) defers rotation until a natural Task boundary (zero tool calls, empty steering queue, and zero pending background notices) so an active Task is never wiped mid-loop.
   - Neither `compaction` hooks nor `stop` hook `compact: true` can trigger when `sessionTurns === 0` on the open shard, preventing back-to-back hook compaction loops.
   - **AMSP closed-vocabulary justification**: Under [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation), `HookPayload.hook` adds `"compaction"`, `HookDecision` adds `"compact"`, `CompactionReason` adds `"hook"`, and `request_begin` adds optional `provider?: string`, `model_id?: string`, and `isolated?: true` for isolated auxiliary or overflow-retry compaction requests (persisting `request_begin(isolated: true)` before any Trace record of an isolated attempt's prompt so a mid-write crash never leaves an untagged prompt in pending input). Stateless renderers require `"hook"` on `compaction_begin` / `compaction_end` because neither `"context"`, `"turns"`, nor `"manual"` (which resets the breaker) applies, and `resumeTrace` requires `isolated: true` because an isolated retry on the active model shares its `(provider, model_id)` yet was never committed to the active client.
   - **Dual circuit breaker (`max_consecutive_failures`, default `3`)**: Consecutive automatic (`"context"`, `"turns"`, or `"hook"`) **summarization** failures increment a summarize-failure counter (even when the rotation itself completes via a hand-off note); once `>= max_consecutive_failures`, automatic compactions skip LLM summarization in favor of deterministic pruning and hand-off until **summarization itself succeeds**, an accepted manual `/compact` starts, `session_update` switches models, or the resolved compaction policy changes. Independently, consecutive `compaction_end(status: "fatal")` opener failures increment a fatal-rotation counter that pauses automatic triggers in the current context and resets only on a **completed rotation (`compaction_end(status: "completed")`)**, an accepted manual `/compact` start, `session_update`, or a policy change.

### Fixed compaction pipeline, cache preservation, and Trace independence

Engine-owned heuristics below (such as the `75%` post-pruning ceiling, `200`-token minimum output size, `5`-file / `25K`-token restoration caps, and `20%` overflow-trim step) are internal defaults that PenguinHarness may tune across releases without changing configuration schemas or Trace compatibility. When compaction runs on a closing context (`_001.jsonl`), its active turn sequence includes both any carried turns inherited when `_001.jsonl` opened and all committed live request spans on `_001.jsonl`:

1. **Stage 1 — Upfront tail fitting (`retain_tokens`) and deterministic tool-output pruning (`prune_tool_outputs`)**:
   - Active history is grouped into complete tool-closed turns `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)` with 1-to-1 `tool_call` / `tool_call_output` pairing. When Stage 2 summarization will run, `retain_tokens > 0`, and the destination `LLMInterface` supports history seeding (`setHistory`), the engine **first** selects the newest whole turns `retained_tail` fitting within both `retain_tokens` and the target's post-compaction headroom budget so `retained_tail` is never pruned by Stage 1 or dropped after Stage 2 summarizes its complement `evicted_prefix` (leaving `retained_tail` empty whenever the destination client lacks `setHistory`, and evicting at least the oldest turn on manual `/compact` over short histories so `/compact` always makes progress).
   - When `prune_tool_outputs.enabled` is `true` (default), the engine protects the newest `max(protect_recent_tokens, tokens(retained_tail))` (`protect_recent_tokens` default `40,000`) and replaces older `tool_call_output` bodies above the engine's minimum size (default `200` tokens) — plus earlier `read_file` outputs covered byte-for-byte within the same uninterrupted read-only span by a **later untruncated** `read_file` of the same canonical path — in memory with `[pruned tool output: <tool_name> <target_summary> (<chars> chars); see <trace_path>]` (and replaces older images outside the protected window with text notes when `strip_old_images` is `true`).
   - **Zero-LLM skip rule**: On an automatic pressure trigger (`reason: "context"`, or `reason: "hook"` without a custom `focus`) in `mode: "summarize"` (excluding model switches), if context-size compaction is enabled (`active_trigger > 0`, taking `floor(compaction_threshold * post_turn_ratio)` for post-turn triggers and `compaction_threshold` otherwise), the destination client supports `setHistory`, and deterministic pruning brings the full projected context (`base_tokens + opening + pruned_turns + pending_inputs`) within the post-pruning hysteresis budget (default `<= floor(0.75 * active_trigger)` and `< window_ceiling`), the engine **skips Stage 2**, carries all pruned turns forward, and proceeds directly to Stage 3.

2. **Stage 2 — Summarization (`summarize_model`) and model-switch preservation**:
   - **Model switches**: An in-session model switch (`Session.switchModel`) closes the running context with an ordinary `manual` compaction that always summarizes on the outgoing model's warm prefix — even when the Agent policy is `mode: "discard"` — ignoring `summarize_model`, Stage 1's zero-LLM skip, and `retain_tokens`: the whole history is summarized, so no verbatim turn crosses to another model. A user stop keeps the outgoing model. When the outgoing model can no longer be reached (no longer configured, or its client cannot be built — it is then sent nothing), when no compaction is configured, or when summarization yields no summary, the switch opens the target's context with the deterministic `[model_switch_from]` hand-off naming the Session and the Trace file it leaves. `restore_state` and the opening are sized against the **validated target model's** threshold and usable window ceiling, and a switch whose mandatory pending payload cannot fit that ceiling is refused before anything is sent or recorded. Turns an earlier compaction kept verbatim, which a switch at zero completed turns holds over to the target, are kept as the target receives them, with foreign `fidelity` and reasoning stripped.
   - **Same-model summarization**: When `summarize_model` is omitted, summarization runs in-band on the active client without mutating its committed history prefix (folding pending tool outputs ahead of the compaction prompt). When `summarize_model` is explicitly set, the engine looks up `{ provider, model_id }` in `.project_config.toml` `[[models]]` and runs single-shot summarization (`max_rounds: 0`) over `[prior_opening_if_any, ...pruned_evicted_prefix]` (preserving context from earlier shard openings across chained rotations) projected for the auxiliary model (foreign `fidelity` and reasoning stripped, `tool_call_id`s normalized, images folded to text notes for a text-only model) on an isolated client (`request_begin` stamped with `{ provider, model_id, isolated: true }` for cost attribution without emitting `session_update`); if the configured `summarize_model` is missing from `[[models]]`, lacks credentials, or fails, the engine logs and surfaces a warning and falls back to the Session's active model (or hand-off note if that also fails).
   - **Overflow recovery and analysis stripping**: Only when a summarization attempt fails with provider evidence of prompt/context-length overflow (such as HTTP `413` or a context-length rejection after standard image-rejection retry, never on schema or parameter errors) does the engine retry boundedly on an isolated client (`isolated: true`) after dropping oldest whole turns from `evicted_prefix` before falling back to the hand-off note. Top-level `<analysis>…</analysis>` and `[analysis]…[/analysis]` blocks outside `[summary]…[/summary]` are stripped before extraction.

3. **Stage 3 — Authorized, confined working-state restoration (`restore_state`)**:
   - Enabled sub-sections (`recent_files`, `scratchpad_plan`, `background_tasks`) assemble inside `[context_summary]` (or `[model_switch_from]`):
     - `recent_files` and `scratchpad_plan` perform unattended disk reads **only when unattended file reads are authorized without interactive prompts** under the Session's active approval mode and tool policy (for instance `allow-all` or `read-only` with `read_file` enabled — omitting disk re-reads under `deny-all` and `always-ask`), and only through a confined capability read that verifies regular UTF-8 text identity, canonical workspace or scratchpad containment, configured [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) `maskPaths`, and case-insensitive exclusion of `.project_config.toml`, `.vault.toml`, `agent_state`, and `.env*` on the opened file itself (omitting any item where authorization or atomic confinement verification is unavailable, or whose current slice is already intact in carried turns).
     - `background_tasks`: snapshots live, directly addressable background `exec_command` processes and direct child `run_subagent` sessions.

4. **Stage 4 — Target capacity bounding and durable Trace independence**:
   - Let `window_ceiling` be `W` minus the [compaction reserve](./PRFC-0045-model-compaction-threshold.md#reference-level-explanation) when context-size compaction is enabled, or `W` minus the output safety margin and minimum output token floor when disabled (unbounded when disabled with no usable window), and let `target_ceiling` be `min(window_ceiling, active_trigger - 1)` when context-size compaction is enabled or `window_ceiling` when disabled. The projected first-request payload is bounded `<= target_ceiling` (aiming best-effort for the engine's soft post-compaction target when fixed base prompt plus user input permits), trimming optional `restore_state` sections first and summary/hand-off prose last (if post-closure input growth before Turn `1` ever forces trimming an already-selected carried turn, a bounded excerpt replaces it inside `[context_summary]`). Whenever non-evictable mandatory payload (`base_tokens + minimal_opening + user_input`) exceeds `active_trigger - 1` (for example on a low manual threshold, or on the automatic threshold's `256,000` cap over a window whose `window_ceiling` is larger) while still fitting `<= window_ceiling`, rotation proceeds within `window_ceiling` and arms a no-reclaim guard suppressing immediate Turn-1 re-triggering until a new request completes.
   - **Durable closure commit, origin safety, and Trace format independence**:
     - Previously written records on `_001.jsonl` are never rewritten; inside `[compaction_begin .. compaction_end]`, any `isolated: true` compaction attempts (including their prompts and replies) contribute only `token_usage` and diagnostics and never enter active history or pending input if the span aborts before closing, and before `compaction_end(status: "completed")` commits, both the assembled `sender: "harness"` `[context_summary]` (or `[model_switch_from]`) opening and the exact selected carried `model_msg` turns (with materialized pruning placeholders) are recorded inside `_001.jsonl`'s closing compaction span so a restart or config edit while shard creation is deferred (`pendingTraceRotation`) recovers the exact opening and carried turns without losing turns excluded from the summary.
     - When `_002.jsonl` materializes atomically (temp-file write + rename on its first write), it records standard [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) records: `session_meta`, opener events, the `[context_summary]` / `[model_switch_from]` opening, any carried `model_msg` turns (with pruned `tool_call_output` placeholders already materialized as plain text, placed right after the opening and before `_002.jsonl`'s first live `task_begin` or new turn input), and subsequent live turns. Carried turns are recorded exactly as the shard's model receives them — produced on that model, or, when a switch held them over, already stripped of foreign `fidelity` and reasoning — so a resume, even from a standalone shard, replays them as last sent; carried turns do not increment `_002.jsonl`'s `sessionTurns` (`0` until a live request completes on `_002.jsonl`) while remaining part of active history for any later `_002 -> _003` compaction.
     - Multi-shard transcript and paged-history readers suppress a carried pre-open `model_msg` on shard `k` **only when its source record is present in an earlier shard of the assembled transcript** (preserving predecessor `tracePosition` cursors for pagination and Session forks, while rendering carried turns normally on partial imports that lack earlier shards, and always keeping the compaction banner and new post-rotation user inputs visible).

### CLI, HTTP preview, and dry-run diagnostics

- **`penguin config compaction` (`cli.config`)**:
  - Resolves `--project-id <id>` from the flag, then `PENGUIN_PROJECT_ID`, then `default_project`, while targeting `.project_config.toml` `[compaction]` unless `--agent-id <id>` is passed explicitly. When a server connection (`--server`, `PENGUIN_API_URL`, or local `server.lock`) is reachable, `set`, `reset`, and `show` use the server's scoped compaction-config routes (preserving unrelated TOML/YAML content and working inside `Workspace Write` sandboxes); offline, `set`/`reset` edit local files under `--root` and `show` parses them without write-back side effects.
  - Model pairs always pass `--summarize-provider <group> --summarize-model-id <id>` on `set` and `--provider <group> --model-id <id>` on `show` (never concatenated `<provider>/<id>`).

- **`penguin session compact` and HTTP endpoints**:
  - `penguin session compact [session_id] [--focus <text>] [--dry-run] [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]`: resolves explicit `session_id`, else `PENGUIN_SESSION_ID`, else the Agent's latest Session.
  - `POST /api/sessions/:sessionId/compact`: accepts `{ focus?: string, whenBusy?: "reject" | "queue" }` (`"reject"` default for Web App `/compact`, `"queue"` used by `penguin session compact`). When idle, enforces existing `compactability()` checks — returning `409` (`nothing_to_compact`, `already_compacted`, or `compaction_not_configured`) when unavailable, or `202 { sessionId, queued: false }` when started. When a Task is running and `whenBusy === "queue"`, returns `202 { sessionId, queued: true }` (replacing any earlier queued `focus`); if the running Task aborts or terminates before reaching a valid turn checkpoint, the queued compaction is cancelled cleanly rather than carrying into a later Task. Non-empty `focus` (`> 4,000` chars or on `mode: "discard"`) returns `400 invalid_request`.
  - `POST /api/sessions/:sessionId/compact/preview` (`penguin session compact --dry-run`): reads Project and Agent configs without write-back side effects, evaluates **both** the automatic checkpoint outcome and the manual `compact` plan (`[estimate]` where LLM summary output size is involved), executes installed `compaction` hook scripts (with `"dry_run": true` on `stdin` and zero Trace writes) **only** when the host provides a `read-only`, `closed-temp`, no-network [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) confinement profile (reporting `not_executed (read-only closed-temp sandbox unavailable)` otherwise, and listing `stop` hooks statically without running them), and returns `200 OK` with zero LLM calls and zero disk writes.

### Corner cases

- **Child subagent Sessions**: Child Sessions (`subagentDepth > 0` or `session_meta.source === "subagent"`) inherit the resolved Project/Agent compaction policy for long tool loops, run zero hooks (`compaction` or `stop`) across live runs, resumes, and `--dry-run`, and keep their Traces isolated from parent `retain_tokens` and `prune_tool_outputs`.
- **Refused ordinary requests (`error_code: "rejected"`)**: When a context with `>= 1` completed turn is refused after image-rejection retry (`< 3` refusal hand-offs in the run), if `prune_tool_outputs` is enabled and deterministic pruning shrinks the projected payload within the post-pruning window budget while reclaiming at least `reserve(W)` tokens, rotation preserves the pruned turns alongside the refusal hand-off note and authorized `restore_state` in zero LLM calls; otherwise it falls back to today's refusal hand-off note plus bounded `restore_state` (overriding `discard` so mid-Task refusal never wipes task context).
- **Unauthorized, missing, symlinked, or secret files during `restore_state`**: Sessions under `deny-all` or `always-ask`, deleted files, directories, binary/non-UTF-8 files, symlinks or hardlinks failing atomic containment or matching `.project_config.toml` / `.vault.toml`, `.env*` files, and paths under `maskPaths` are skipped silently without failing compaction or `--dry-run`.

## Invariants
[invariants]: #invariants

### Compaction policy resolves per field from Agent to Project to defaults

> However Project or Agent configurations are edited or left unset, every Session resolves each [compaction policy](./PRFC-0046-configurable-compaction.md#guide-level-explanation) field from the Agent's [Agent State](./PRFC-0015-agent-state.md#guide-level-explanation) override first, the Project configuration second, and built-in model-aware defaults last.

Per-field resolution lets a Project set shared compaction defaults once while allowing one specialized Agent to override a single field without re-specifying the rest.

Replacing the whole block instead of merging per field, or pre-seeding scalar defaults onto new Agents that shadow Project settings, would defeat Project-level configuration.

### Session Traces stay independent of compaction configuration versions

> Whatever [compaction policy](./PRFC-0046-configurable-compaction.md#guide-level-explanation) produced a rotation and however PenguinHarness evolves its internal compaction pipeline across releases, previously written records on closed Trace shards remain byte-for-byte unchanged and rotated shards record only standard [AMSP](./PRFC-0018-amsp.md#reference-level-explanation) records that resume without reading historical configuration schemas.

Predecessor shards close append-only with the committed opening inside the closing compaction span, and rotated shards materialize their opening summary, restored state, and any carried verbatim turns directly as standard AMSP records rather than storing configuration ASTs or custom slice-pointer grammars.

Coupling Session resumption to version-specific pipeline schemas or strict unknown-key failures would strand existing Sessions when users upgrade PenguinHarness.

### Ordinary turns keep cache-eligible prefixes untouched until a trigger fires

> While a Session runs ordinary turns below its active compaction triggers, [deterministic tool-output pruning](./PRFC-0046-configurable-compaction.md#guide-level-explanation) never mutates the already-committed request prefix of the open context.

Pruning runs only after a built-in, CLI, hook, or overflow trigger fires at a rotation boundary, and in-band summarization sends its prompt on top of the untouched active prefix.

Rewriting older tool outputs on every turn would invalidate upstream prompt-cache prefixes across the context window and multiply input token costs.

### Installed trigger hook scripts stay sandboxed, non-fatal, and loop-bounded

> However an installed [compaction trigger hook](./PRFC-0046-configurable-compaction.md#guide-level-explanation) script is written or fails, it executes out-of-process under the Session's [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) policy, cannot terminate an active Session on hook error, and cannot trigger another compaction on a freshly rotated context with zero completed turns.

Subprocess execution under the Session's confiner and timeout keeps arbitrary user scripts out of the core engine process, failed hooks degrade to no opinion with an audited `hook` event, read-only dry-run previews refuse to execute hook scripts without `read-only`, `closed-temp`, no-network confinement, and the zero-turn guard prevents back-to-back compaction loops.

Loading user trigger scripts in-process or allowing hooks to fire at zero turns would let a buggy script bypass confinement, crash the server, or trap a Session in infinite rotations.

### Working-state restoration obeys authorization, confinement, and secret exclusions

> Whatever paths appear in historical tool calls or inside the Session scratchpad, [working-state restoration](./PRFC-0046-configurable-compaction.md#guide-level-explanation) reads only regular text files authorized for unattended access strictly within the permitted workspace or scratchpad roots while enforcing [sandbox](./PRFC-0009-sandbox.md#reference-level-explanation) masked paths and secret-store exclusions.

Restoration skips unattended disk reads whenever interactive per-read approval is required or tool access is denied, verifies canonical containment and file identity through the confined file capability, and excludes `.project_config.toml`, `.vault.toml`, `agent_state`, and `.env*` files.

Skipping approval checks, confinement, or secret exclusions during compaction would leak unauthorized host files or credentials into the Trace shard and upstream model prompt.

## Drawbacks
[drawbacks]: #drawbacks

- Resolving compaction settings across `.project_config.toml` and `agent_state/system_config.yaml` adds a two-layer merge and provenance display (`penguin config compaction show`), though `thinking_level` already establishes the same Project-to-Agent fallback pattern.

- Seeding carried verbatim turns (`retain_tokens` or zero-LLM pruned history) into the rotated shard duplicates those JSONL records across the rotation boundary in exchange for single-file self-contained resumption, zero cross-shard pointer fragility, and upgrade compatibility.

- Running subprocess `compaction` trigger hooks adds one confined Node spawn per turn checkpoint on Agents that install a `compaction` hook package; Agents without one pay zero overhead.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **User-ordered `steps: [...]` YAML pipeline DSL and cross-shard slice-pointer trailers**. Expressing compaction as a 5-primitive YAML step list with cross-shard pointer syntax (`#turns=...[mask=...]`) makes configurations hard for both humans and Agents to author, prevents PenguinHarness from evolving internal pipeline ordering without breaking saved configs, and couples Session resumption to fragile cross-shard pointer grammars.

  Flat declarative policy knobs over a single engine-owned pipeline capture the same capabilities (deterministic pruning that can skip LLM summarization, tail retention, cheap-model summarization, state restoration, and soft post-turn triggers) with a fraction of the surface area and full upgrade safety.

- **In-process JavaScript compaction plugins (as in `dsh` SDK plugins)**. `dsh` separates `CompactionTrigger` and `CompactionEngine` cleanly in TypeScript, which works well for an embedded CLI library; in PenguinHarness's multi-session server with per-Session OS sandboxes, loading user JavaScript into the server process bypasses confinement.

  Adopting `dsh`'s trigger-versus-engine separation over PenguinHarness's existing sandboxed `hooks.json` subprocess contract (`compaction` and `stop` hooks) plus `penguin session compact` gives users arbitrary custom triggers safely.

- **Pruning old tool outputs in memory on every turn**. Mutating turn `N - 10` on every turn invalidates prompt-cache prefixes on every subsequent turn.

  Deferring deterministic pruning until a compaction trigger actually fires preserves cache-eligible request prefixes during ordinary turns while still avoiding LLM summarization calls whenever deterministic pruning brings projected occupancy within the post-pruning budget.

- **Defaulting `penguin config compaction` `--agent-id` to `PENGUIN_AGENT_ID` inside Sessions**. Because `PENGUIN_AGENT_ID` is always set inside server-driven Sessions, falling back to it implicitly would make an Agent running `penguin config compaction set` silently edit only itself instead of its Project (`PENGUIN_PROJECT_ID`).

  Inheriting `PENGUIN_PROJECT_ID` while keeping `--agent-id` explicit targets the caller's Project unambiguously and matches `penguin config model`.

## Prior art
[prior-art]: #prior-art

- **`dsh` (`@deepseek-ai/dsh-compaction`, `@deepseek-ai/dsh-compaction-basic`, `@deepseek-ai/dsh-compaction-tool-result-pruner`)** cleanly separates `CompactionTrigger` (*when* to trigger: token pressure, context overflow, manual `/compact`) from `CompactionEngine` (*how* to compact), runs deterministic tool-result pruning before LLM summarization so compaction skips the LLM call whenever pruning brings context below threshold, and provides `--dump-config` for inspecting effective merged configuration.

  This RFC adapts all three ideas to PenguinHarness's two-layer Project/Agent config, sandboxed subprocess hooks, prompt-cache invariants, and AMSP Trace shards.

- **Claude Code** restores recent files and plan/task state after compaction, strips `<analysis>` scratchpads from summaries, runs command hooks over JSON stdin/stdout, and bounds repeated failures with a circuit breaker.

- **OpenAI Codex CLI** supports proactive post-turn compaction thresholds (`post_turn_ratio` here) and recovers from compaction context-length rejections by trimming the oldest turns from the front.

- **`pi` coding agent** retains a configurable token budget of recent complete turns verbatim (`keepRecentTokens`, `retain_tokens` here) while summarizing only the evicted prefix, and accepts `/compact [focus]` instructions.

- **SWE-agent, OpenHands, JetBrains Research ("The Complexity Trap", NeurIPS 2025 Workshop), and ACON (Kang et al., 2025)** demonstrate that observation masking and file-read deduplication reclaim large fractions of coding-agent windows without LLM latency when amortized to respect prompt caches, and that lightweight auxiliary models (`summarize_model`) produce effective structured checkpoints at lower cost.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Web App Project and Agent compaction controls**: Surfacing `[compaction]` defaults in Project Settings alongside per-Agent provenance badges and a one-click dry-run preview in the chat context panel.

- **Per-model policy overrides**: Extending [PRFC-0045](./PRFC-0045-model-compaction-threshold.md#future-possibilities) so specific `[[models]]` entries can customize `post_turn_ratio` or `retain_tokens` alongside thresholds.

- **Provider-native compaction endpoints**: Integrating upstream server-side compaction APIs as an internal transport optimization behind Stage 2 without changing `[compaction]` or Trace invariants.

---

## Changes

### v1.0.0

- Initial version.
