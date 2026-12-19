# PRFC-0017 Session Hooks

[中文版](PRFC-0017-session-hooks.zh.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

Core owns typed Session lifecycle points on one tool/approval path and one AMSP Trace stream, composing SDK callbacks, Agent-installed hook packages, and explicit `.codex` sources through `SessionHooks` and `AgentAssembly`. The contract covers 12 Codex-compatible events plus 6 Penguin additions (`PreModelRequest`, `PostModelRequest`, `ContextPrepare`, `PostToolBatch`, `ToolResultTransform`, `AgentSettled`), while `PluginLibraryModule.hooks` adds a nested `hooks` map to existing hook packages and Goal and Plan keep legacy host-trigger behavior. Workspace `.codex` and new-contract executable hooks require explicit grants over reviewed files, and raw Traces stay immutable beside recorded projections.

## Motivation
[motivation]: #motivation

Today's three hooks (`user_prompt`, `pre_tool_use`, `stop`) cover only `agent_state/hooks/` and in-process callbacks. They cannot load `.codex` hook configs, inspect model attempts or compaction, react after a tool batch, or trim verbose tool output before the model reads it.

For example, an Agent hitting noisy failed test logs can write a small `ToolResultTransform` script in `agent_state/hooks/` that drops progress lines and keeps failing assertions. Once a user reviews and grants it, the next model context passes the trimmed output to the model while keeping the raw log in the Trace.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Core runs hooks at explicit Session boundaries on one tool/approval path and one AMSP Trace stream—no separate plugin loader, hook runtime package, or second event bus. `AgentAssembly` and `SessionHooks` compose three sources per model context: SDK callbacks, installed `agent_state/hooks/<name>/hooks.json` packages, and explicit `.codex` sources.

`PluginLibraryModule.hooks` extends the existing hook package with an optional nested `hooks` map beside legacy `stop`, `pre_tool_use`, and `user_prompt` entries; Goal and Plan keep legacy `trigger: "host"` `user_prompt` behavior. Telemetry, UIs, and auditing observe the AMSP stream where possible instead of adding observation-only hooks, per-token hooks, or history mutation.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Composition, grants, and execution

`Agent` builds `SessionHooks` when a model context opens or rotates, composing SDK callbacks (`AgentAssembly` and `SessionHooks`), installed `agent_state/hooks/<name>/hooks.json` packages, and explicit `.codex` sources. Edits take effect at the next context.

`hooks.enabled` (`system_config.yaml`) and Project policy gate discovery. Workspace `.codex/hooks.json` and `.codex/config.toml` (repo root through `cwd`) load only when enabled; user Codex hooks load only from an explicit `codexHome` (never ambient `CODEX_HOME`, `~/.codex`, or a server home). `PluginLibraryModule.hooks` writes its optional nested `hooks` map into the same `hooks.json` beside legacy `stop`, `pre_tool_use`, and `user_prompt` lists (root-Session only). Goal and Plan keep legacy `trigger: "host"` invocation.

Workspace `.codex` scripts never run implicitly. Executable hooks from `.codex` sources or the nested `hooks` contract require an explicit grant scoped by identity, host, checkout, and content digest, rechecked before execution and invalidated on edits or privilege changes (including Agent-authored hooks). Review and digests cover only hook config (`hooks.json`, `config.toml`), directly referenced scripts, and package files—not transitive shell dependencies, `PATH` binaries, or runtime-loaded files, which stay bounded by confinement and Project policy. Legacy `stop`, `pre_tool_use`, and `user_prompt` entries keep their existing `hooks.enabled` and sandbox path rather than this new grant gate; SDK callbacks are host code.

Handlers are `command` subprocesses or Session `Environment` `mcp_tool` calls on the single tool/policy path. Matching command hooks run concurrently and merge deterministically (`deny`/block overrides `allow` and cancels rewrites); `async` hooks run off the critical path without deciding. Defaults: sanitized env, `60s` timeout (overridable), abort kill, fail-closed sandbox, command output limits (`256 KiB` stdout, `64 KiB` stderr), caps on combined `additionalContext` (`65536` characters) and transformed output (`262144` characters), bounded hook recursion depth, and `5` consecutive Codex `Stop` continuations (`stop_hook_active: true`; legacy `stop` keeps existing behavior). Project `[command_policy]`, confinement, and user cancellation always prevail.

### Codex compatibility and tool boundaries

Supported Codex events (12): `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest` (prompt-only), `PostToolUse`, `Stop`, `Interrupt` (cleanup only; never resumes cancelled work), `SubagentStart`, `SubagentStop`, `PreCompact` (`continue: false` stops compaction), and `PostCompact` (success-only).

Command hooks support Codex JSON I/O, matchers (native, canonical MCP, `apply_patch`), and exit `0`/`2` rules (`UserPromptSubmit` plain text). This targets practical compatibility, not exhaustive upstream parity; errors and unsupported events or fields emit non-fatal diagnostics and never fake payloads.

Long shell calls keep one logical `Bash` `tool_use_id`: `PreToolUse` fires once on `exec_command`, polls and `input_command` do not re-fire it, and `PostToolUse` fires once on final exit (including non-zero), ignoring intermediate yields. `PreToolUse` rewrites pass schema validation and full `[command_policy]` and approval re-authorization on the single approval path.

### Penguin additions and replay

- `PreModelRequest` / `PostModelRequest`: fire before and after a model attempt when post-hoc AMSP observation is not enough.
- `ContextPrepare`: appends bounded context on open or rotation, keeping the system prefix cacheable.
- `PostToolBatch`: fires once in call order after a tool batch finishes.
- `ToolResultTransform`: reshapes settled tool outputs for the model while keeping raw Trace `tool_call_output` and status immutable.
- `AgentSettled`: fires when the loop reaches idle after `Stop`, steering, and background notices drain, distinct from `Stop` and `SessionEnd`.

Recorded projections sit in the Trace beside raw outputs and provider fidelity payloads under normal redaction, retention, and size caps, tagged with source and version or digest. Recovery replays committed AMSP records and reuses recorded projections without re-running historical hooks.

## Invariants
[invariants]: #invariants

### Original results stay immutable beside recorded projections

> However a hook transforms output or prepares context, the Trace still keeps raw tool results with immutable status beside bounded recorded projections, provenance, and provider fidelity payloads.

Mutating raw outputs or dropping projections corrupts replay, provider fidelity records, and debugging.

### Executable hooks require explicit scoped grants

> Whenever a Session loads executable hooks from `.codex` sources or the new nested hook contract, they run only under an explicit grant scoped by identity, host, checkout, and reviewed content—hook config, referenced scripts, and package files—rechecked before execution and invalidated on edits or privilege changes.

Review digests cover only config, directly referenced scripts, and package files—not transitive shell dependencies, which stay bounded by confinement and Project policy. Legacy `stop`, `pre_tool_use`, and `user_prompt` packages keep their `hooks.enabled` path rather than passing through this grant gate. Without explicit grants on `.codex` and new-contract hooks, repo opens or Agent edits could run unreviewed code.

### Policy, confinement, and cancellation prevail

> Whatever a hook returns, Project `[command_policy]`, configured confinement, and user cancellation still prevail.

Violating this lets hooks bypass approval, escape sandboxes, or block stops.

### Argument rewrites pass re-validation and re-authorization

> Whenever `PreToolUse` rewrites arguments, the call still passes schema validation and full re-authorization on the Session's single approval path before execution.

Skipping either lets forbidden commands or bad arguments past approval.

### Recovery reuses recorded projections without re-running hooks

> Whenever a Session recovers from a Trace, replay reuses recorded projections from committed AMSP records without calling historical hooks.

Re-running hooks duplicates side effects and drifts from original model input.

## Drawbacks
[drawbacks]: #drawbacks

Twelve Codex events and six Penguin additions widen the Session loop and add sync subprocess latency. Explicit grants add review friction while leaving transitive shell dependencies to confinement and policy, legacy packages keep a separate trust path, and recorded projections add Trace storage.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

Composing SDK callbacks, existing hook packages (with a nested `hooks` map in `PluginLibraryModule.hooks`), and explicit `.codex` sources in `SessionHooks` and `AgentAssembly` avoids a separate plugin loader, hook runtime package, or second event bus. A custom schema duplicates config and merge rules; ambient `CODEX_HOME` or implicit repo scripts open code-execution holes; mutating history or adding a second bus breaks caching and replay.

## Prior art
[prior-art]: #prior-art

Codex Hooks and Claude Code hooks established JSON command hooks, matchers, exit codes, and async handlers. Git hooks and editor task runners showed repo scripts need explicit grants. Existing `SessionHooks` and hook packages validated isolated core execution under Project policy.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- `mcp_tool` argument mapping for tools with custom schemas.
- Whether `ToolResultTransform` can transform non-text outputs such as images.
- Non-goals: exhaustive upstream Codex parity, automated hook synthesis or evaluation frameworks, remote webhooks, cross-Session orchestration.

## Future possibilities
[future-possibilities]: #future-possibilities

Trace views can show raw outputs beside recorded projections, and small helpers can let an Agent draft and diff a `ToolResultTransform` or `ContextPrepare` hook for review.

---

## Changes

### v1.0.0

- Initial version defining core-composed Session Hooks (`SessionHooks` / `AgentAssembly`, nested `PluginLibraryModule.hooks`), 12 Codex-compatible events, 6 Penguin additions, explicit `codexHome` and scoped grants, recorded projections, and invariants.
