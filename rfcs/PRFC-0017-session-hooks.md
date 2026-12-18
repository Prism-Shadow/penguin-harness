# PRFC-0017 Session Hooks

[中文版](PRFC-0017-session-hooks.zh.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

This RFC adopts Codex Hooks as PenguinHarness's single public hook contract and adds four Penguin extensions for context, batch, and agent lifecycle boundaries. Existing Agent State scripts and SDK callbacks stay supported on the same engine, executable hooks require explicit grants, and raw Traces stay separate from recorded projections.

## Motivation
[motivation]: #motivation

Today's three hooks (`user_prompt`, `pre_tool_use`, `stop`) cover only `agent_state/hooks/` and SDK callbacks. They lack output shaping, batch feedback, permission/compaction/model-attempt hooks, and Codex config loading.

Noisy failed test logs flood turns and burn prompt cache. From development Traces, an Agent can propose an Agent-owned `ToolResultTransform` hook in `agent_state/hooks/` to filter progress lines and keep failure diagnostics. After review, independent evaluation tests it on untouched held-out tasks for success and token/cache cost, keeping the hook or rolling back the Agent State snapshot with no added privilege.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

One engine runs Codex Hooks, four Penguin extensions, legacy Agent State scripts, and SDK callbacks with no adapter layer. Hooks run at explicit Session boundaries and return typed decisions. Read-only AMSP observers handle telemetry, UIs, and evaluation over one record stream, with no second event bus, per-token hooks, or history mutation.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Discovery, grants, and execution

`hooks.enabled` in `system_config.yaml` and Project policy gate discovery across `.codex/hooks.json` and `config.toml` (repo root through `cwd`), bound-user `$CODEX_HOME` (default `~/.codex`), `agent_state/hooks/<name>/hooks.json`, and SDK callbacks. Unbound, hosted, multi-user, or unattended Sessions never read a server home or ambient `CODEX_HOME`.

Project scripts never run implicitly. Executable hooks require an explicit grant scoped by identity, host, checkout, and content, rechecked before each execution and invalidated by any package edit or privilege change (including Agent-authored hooks). Edits resolve at the next model context.

Handlers support `command` subprocesses and Session Environment `mcp_tool` calls. Matching command hooks run concurrently (no `parallel` key) and merge deterministically, with blocking or `deny` overriding `allow` and cancelling rewrites. `async` hooks run off the critical path without deciding. Subprocesses run with sanitized environments, timeouts, abort kill, fail-closed sandbox confinement, recursion and continuation caps, and size bounds. Project `[command_policy]`, confinement, and user cancellation prevail.

### Codex compatibility and tool boundaries

Supported Codex events: `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest` (prompt-only), `PostToolUse`, `Stop`, `Interrupt` (observational, never resumes cancelled work), `SubagentStart`, `SubagentStop`, `PreCompact` (`continue: false` stops compaction), `PostCompact` (success-only), `PreModelRequest`, and `PostModelRequest`. Legacy `user_prompt`, `pre_tool_use`, and `stop` scripts stay root-Session only.

Command hooks preserve Codex JSON I/O, matchers (native, canonical MCP, `apply_patch`), exit `0`/`2` rules (`UserPromptSubmit` plain text), and non-fatal diagnostics for errors or unsupported fields/events (never faked), verified by same-script tests.

Long shell calls use one logical `Bash` `tool_use_id`: `PreToolUse` fires once on `exec_command`, polls and stdin writes (`input_command`) do not trigger `PreToolUse`, and `PostToolUse` fires once at final exit (including non-zero), ignoring intermediate yields. `PreToolUse` argument rewrites pass schema validation and full `[command_policy]` and approval re-authorization before execution.

### Penguin extensions and replay

- `ContextPrepare`: appends bounded context on open or rotation, keeping prefix stability and prompt caching.
- `PostToolBatch`: fires once in call order after a tool batch finishes for batch feedback.
- `ToolResultTransform`: reshapes settled tool outputs for model-visible context, keeping Trace `tool_call_output` and status immutable.
- `AgentSettled`: fires when the loop reaches idle after `Stop`, steering, and background notices drain, distinct from `Stop` and `SessionEnd`.

Projected content is recorded in the Trace beside raw outputs and verbatim provider `fidelity` payloads under normal redaction and retention, tagged with source and hook version or content digest. Recovery replays committed AMSP records and reuses recorded projections without calling historical hooks.

## Invariants
[invariants]: #invariants

### Original results stay immutable beside recorded projections

> However a hook transforms output or prepares context, the Trace still preserves raw tool results with immutable status beside bounded recorded projections, provenance, and provider fidelity payloads.

Breaking this corrupts replay, fidelity bytes, and evaluation baselines.

### Executable hooks require explicit scoped grants

> Whatever hook definitions a Session discovers, executable code still runs only under an explicit grant scoped by identity, host, checkout, and content, rechecked before execution and renewed on any package or privilege change.

Implicit execution lets repo opens or Agent edits run untrusted code.

### Policy, confinement, and cancellation prevail

> Whatever a hook returns, Project `[command_policy]`, configured confinement, and user cancellation still prevail.

Violating this lets hooks bypass approval, escape sandboxes, or block stops.

### Argument rewrites pass re-validation and re-authorization

> Whenever `PreToolUse` rewrites arguments, the call still passes schema validation and full re-authorization before execution.

Skipping either lets forbidden commands or bad arguments past approval.

### Recovery reuses recorded projections without re-running hooks

> Whenever a Session recovers from a Trace, replay reuses recorded projections from committed AMSP records without calling historical hooks.

Re-running hooks duplicates side effects and drifts from original model input.

## Drawbacks
[drawbacks]: #drawbacks

Fourteen Codex and four Penguin events widen the Session loop and add sync subprocess latency. Explicit grants add review friction, parity tracks upstream Codex, and recorded projections add storage overhead.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

Adopting Codex Hooks avoids a parallel format and adapter layer. Extending legacy hooks into a custom schema duplicates config and merge rules. Implicit repo execution opens a code-execution hole, and history mutation or a second event bus breaks caching and replay.

## Prior art
[prior-art]: #prior-art

Codex Hooks and Claude Code hooks established JSON command hooks, matchers, exit codes, and async hooks. Git hooks and editor task runners showed repo scripts need explicit grants. PenguinHarness's existing packages and SDK callbacks validated isolated execution under Project policy.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- `mcp_tool` argument mapping for custom schemas.
- Default byte caps for transforms, projections, and multi-hook context.
- Image transforms in `ToolResultTransform`.
- Non-goals: automated RSI synthesis, remote webhooks, cross-Session orchestration.

## Future possibilities
[future-possibilities]: #future-possibilities

RSI toolkits can automate proposing and held-out testing Agent-owned `ToolResultTransform` or `ContextPrepare` hooks after review with Agent State rollback. Trace views can display raw outputs beside recorded projections.

---

## Changes

### v1.0.0

- Initial version defining Codex-compatible Session Hooks, four Penguin extensions, explicit grants, recorded projections, and invariants.
