# PRFC-0017 Session Hooks

[中文版](PRFC-0017-session-hooks.zh.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent
- Related: [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.md)

## Summary
[summary]: #summary

This RFC adopts Codex Hooks as PenguinHarness's foundational public hook contract and adds six Penguin extension points at explicit Session boundaries. Hooks return minimal typed decisions while read-only AMSP observers handle telemetry and state inspection. Executable hooks require an execution grant separate from declarative read trust, original Traces stay distinct from recorded model-visible projections, and existing Agent State script packages and SDK callbacks keep working.

## Motivation
[motivation]: #motivation

Today's three hook points (`user_prompt`, `pre_tool_use`, `stop`) cover only installed script packages in Agent State (`agent_state/hooks/`) and existing SDK callbacks. They cannot reshape tool outputs, deliver batch feedback after concurrent tool calls finish, handle permission prompts or compaction, observe individual model attempts, or load workspace and user Codex hooks.

Repeated failed test logs expose this gap. Test runs flood turns with verbose progress output that fixed head-and-tail truncation still leaves noisy. Inspecting development Traces, an Agent can identify repeated failed test logs and propose an Agent-owned `ToolResultTransform` hook in `agent_state/hooks/` that drops progress lines while retaining failure diagnostics. An independent evaluation then tests that hook against untouched held-out tasks on task success and token/prompt-cache cost, keeping the change or restoring the previous Agent State snapshot—with no added privilege. Current RSI toolkits do not automate this yet; this RFC provides the bounded, snapshottable hook seam such workflows need.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Session Hooks run at well-defined Session boundaries and return minimal typed decisions. Telemetry, UIs, and evaluators remain read-only AMSP observers over the single record stream and Trace. Hooks add no second event bus, forbid arbitrary history mutation, and never run per token or streaming chunk.

Original Traces stay separate from model-visible context. The Trace preserves raw tool outputs (with immutable result status), hook decisions, and verbatim provider `fidelity` payloads, while recording bounded model-visible projections and hook provenance alongside original results so replay stays consistent and cache cost stays measurable.

Codex Hooks serves directly as the public contract on one unified engine, with six Penguin extensions and no adapter layer. Reading repository instructions under [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.md) never authorizes running hook code; executable definitions always pass their own execution-grant boundary.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Discovery, execution grants, and handlers

Hook discovery and activation are governed by `hooks.enabled` in `system_config.yaml` and Project policy, combining `.codex/hooks.json` and Codex `config.toml` walked inclusively from a trusted repo root through `cwd`, user `$CODEX_HOME` (defaulting to `~/.codex` when unset or empty) for an explicitly bound execution user, installed Agent State packages (`agent_state/hooks/<name>/hooks.json`), and existing SDK callbacks. Hosted, multi-user, unattended, or unbound Sessions never read an implicit server home or ambient `CODEX_HOME`.

Declarative read trust under [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.md) never grants hook execution. Every executable hook definition requires an explicit, separate execution grant scoped by identity, host, checkout, and content. Any new or modified hook package, or any privilege change, invalidates the prior grant and requires renewed review before running—including Agent-authored hooks. Edited hook packages resolve at the next model context, and trust is rechecked before every execution.

Handlers support `command` subprocesses and Session Environment `mcp_tool` calls. There is no `parallel` configuration key: matching command hooks for an event start concurrently and merge deterministically. Only synchronous handlers can decide; `async` command hooks run off the critical path and cannot change the operation.

Command hooks preserve Codex stdin/stdout JSON and event-specific matcher and exit-code behavior. On exit `0`, structured stdout parses as JSON (empty means no opinion), while for `UserPromptSubmit` plain-text stdout on exit `0` adds prompt context. Exit `2` applies event-specific blocking or feedback from stderr. Other non-zero exits, invalid JSON where JSON is required, or timeouts record non-fatal diagnostics.

Command scripts run in isolated subprocesses with sanitized environments, timeouts, and abort termination, inside the Session sandbox when configured (failing closed if configured confinement cannot be enforced). Recursion guards block self-triggering `mcp_tool` loops and cap continuations and subagent spawns, and hook outputs, projections, stderr reasons, and `hook` events are size-bounded. Project `[command_policy]`, configured sandbox confinement, and user cancellation prevail over every hook.

### Codex events and compatibility

- **Session and prompt** (`SessionStart`, `SessionEnd`, `UserPromptSubmit`) cover startup or live resume setup, clean shutdown, and prompt context or blocking before the first request.
- **Tool lifecycle** (`PreToolUse`, `PermissionRequest`, `PostToolUse`) cover pre-execution checks and argument rewrites, permission decisions (`PermissionRequest` fires only when the harness would actually prompt the user), and post-call feedback without mutating Trace records.
- **Task and subagent** (`Stop`, `Interrupt`, `SubagentStart`, `SubagentStop`) cover Task stop or continuation, observational abort cleanup that never resumes cancelled work, and child/subagent start and stop. Legacy Penguin hook scripts (`user_prompt`, `pre_tool_use`, `stop`) remain supported on this engine for the root Session only, distinct from child/subagent events.
- **Compaction and model attempts** (`PreCompact`, `PostCompact`, `PreModelRequest`, `PostModelRequest`) cover pre-compaction handling (returning `continue: false` stops before compaction), post-compaction setup (`PostCompact` fires only on successful compaction), and upstream model-attempt hooks including retries.

Each shell invocation has exactly one logical `Bash` `tool_use_id`: `PreToolUse` fires once on command launch (`exec_command`); subsequent transport polls or stdin writes (`input_command`) never trigger another `Bash` `PreToolUse`; and `PostToolUse` fires once at final command exit—including non-zero exit—never at intermediate yields. Matchers also recognize native tool names, canonical MCP tool names, and `apply_patch` aliases.

Whenever `PreToolUse` rewrites tool arguments, the rewritten call must be re-validated against the tool schema and re-authorized against Project `[command_policy]` and approval rules before execution. In deterministic decision merging, blocking or `deny` overrides `allow` and cancels rewrites.

Compatibility is verified by same-script behavioral tests checking observable inputs, decisions, exit codes, and Trace records. Unsupported Codex events or payload fields emit explicit diagnostics and are never faked with synthetic payloads.

### Penguin extension points and replay

- `ResourcesDiscover` contributes candidate resource paths strictly within existing [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.md) trust and path grants.
- `InstructionsLoaded` is observational and fires after `AGENTS.md`, workspace instructions, and Skill metadata resolve.
- `ContextPrepare` runs on context open or rotation and appends bounded context, preserving prefix stability and prompt caching.
- `PostToolBatch` runs once after all tool calls in the current batch finish in call order, delivering batch feedback after all results rather than at `request_end`.
- `ToolResultTransform` reshapes settled tool outputs for model-visible projected context while keeping the original `tool_call_output` and its result status immutable in the Trace.
- `AgentSettled` runs only when the run loop reaches idle after `Stop` continuations, steering, and background notices drain, staying distinct from `Stop` (in-run continuation) and `SessionEnd` (Session close).

When `ToolResultTransform` reshapes a tool output or context hooks produce projected content, the Trace records the bounded actual model-visible projection alongside the original tool result under normal Trace redaction and retention policies, together with the source and hook version or content digest. On recovery, replay reconstructs committed state from AMSP records and reuses the recorded projection directly, never calling historical hooks.

## Invariants
[invariants]: #invariants

### Original results stay immutable beside recorded projections

> However a hook transforms tool output or prepares context, the append-only Trace preserves the original tool result and its immutable status alongside the bounded model-visible projection, provenance, and verbatim provider fidelity payloads.

Breaking this corrupts replay, provider fidelity bytes, and evaluation baselines.

### Execution grants stay separate from read trust

> Whatever declarative resources a Session trusts under PRFC-0016, executable hook definitions still require an explicit separate grant scoped by identity, host, checkout, and content—rechecked before execution and renewed on any new or changed package or privilege, including Agent-authored hooks—and unbound Sessions never read an implicit server home.

Conflating read trust with execution or skipping rechecks exposes hosts to untrusted or silently modified code.

### Project policy, configured sandboxing, and cancellation prevail

> Whatever decision or continuation a hook returns, Project command policy, configured sandbox confinement, and user cancellation still prevail.

Violating this lets repository or Agent-authored hooks bypass approval, escape confinement, or block user stops.

### Rewrites pass re-validation and re-authorization

> Whenever `PreToolUse` modifies tool arguments, the rewritten call still passes schema validation and full re-authorization before execution.

Skipping either check lets hooks pass forbidden commands or invalid arguments around approval.

### Recovery reuses recorded projections without re-running hooks

> Whenever a Session recovers from a Trace, replay reconstructs committed state and reuses recorded model-visible projections from AMSP records without calling historical hooks.

Re-running historical hooks on restart duplicates side effects and can drift from the original model input.

## Drawbacks
[drawbacks]: #drawbacks

Supporting fourteen Codex events plus six Penguin points widens the Session loop and adds hot-path subprocess latency. Maintaining behavioral test parity requires tracking upstream Codex changes and diagnosing gaps. Separate execution grants add review friction when hook packages are added or edited, and recording bounded projections beside raw outputs adds inspection and storage overhead.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

Adopting Codex Hooks directly avoids two incompatible contracts and eliminates a separate adapter layer. Extending the three legacy hooks into a custom format would duplicate config semantics and drift on merge rules. Reusing PRFC-0016 read trust for scripts would silently turn declarative reading into code execution. Arbitrary history mutation or a second event bus breaks prompt caching and lossless replay, while keeping only three hooks blocks post-tool workflows and context-projection experiments.

## Prior art
[prior-art]: #prior-art

Codex Hooks and Claude Code hooks established JSON command protocols, matchers, exit-code rules, and async hooks for coding agents. Git hooks and editor task runners showed why executable repository definitions require explicit authorization separate from reading a checkout. PenguinHarness's existing hook packages and SDK callbacks proved subprocess isolation under Project-policy precedence.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Argument mapping for `mcp_tool` hooks targeting custom tool schemas.
- Default byte caps for `ToolResultTransform` output, recorded projections, and multi-hook context.
- Whether `ToolResultTransform` may alter tool images alongside text.
- Non-goals include automatic RSI hook synthesis, remote webhook transports, and cross-Session orchestration.

## Future possibilities
[future-possibilities]: #future-possibilities

Once Session Hooks stabilize, RSI toolkits can inspect development Traces to propose Agent-owned `ToolResultTransform` or `ContextPrepare` hooks, evaluate them on untouched held-out tasks under explicit quality and cache-cost budgets after review, and retain or roll back via Agent State snapshots. Trace views can display raw outputs beside recorded model-visible projections.

---

## Changes

### v1.0.0

- Initial version defining Codex-compatible Session Hooks, six Penguin extension points, separate execution grants, recorded projections, and invariants.
