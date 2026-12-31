# PRFC-0017 Session Hooks

[中文版](PRFC-0017-session-hooks.zh.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

A Session consults an Agent's hook packages at four points: `user_prompt`, `pre_tool_use`, `tool_result` and `stop`. This document adds `tool_result`: a script reads what a tool returned and may answer with the text the model reads instead. The original stays in the Trace, and so does the text the model read.

## Motivation
[motivation]: #motivation

A failing test run can return hundreds of passing lines around the one that matters. The model pays for all of them again in every later request. A hook can refuse a call before it runs, but nothing can shorten its result.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

A hook package lists a script under `tool_result` in its `hooks.json`, beside the points it already uses. The script gets the call and its result on stdin. It prints `{ "result": "…" }` to replace the text, or nothing to leave it alone. For example, a script recognizes a test command, drops the lines of passing tests and says how many it left out.

The person watching sees the changed text on the tool's card, with the hook's name and a way to see the original.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

- **One contract for all points.** A `tool_result` script is installed, imported, switched off, timed out and confined like any other hook script.
- **What is offered.** Each result a turn's tool returned, a failed one included. A denied call has no result to offer. The calls of a compaction and the tools of a subagent's Session consult no hook.
- **What may change.** The text only. Status and images stay, and the script is not given the images.
- **Several hooks** run in order, each on the text the one before it left. The model reads the last text.
- **No usable answer.** A blank answer, a failure, a timeout or an answer that adds too much text leaves the text as it was, and the next hook runs. A failure is recorded. A user's stop does not wait for a hook.
- **The record.** The result is recorded first, as the tool returned it. Each change follows as a `hook` record that names the call and holds the new text. No record is rewritten and no record type is added.
- **Secrets.** Redaction happens before the hook. The script sees nothing the model would not have seen. A hook is no redaction mechanism, because the original stays in the Trace.

## Invariants
[invariants]: #invariants

### The original is kept

> Whatever a hook answers, the Trace keeps the result as the tool returned it.

Without it, nobody could tell a wrong hook from a wrong tool.

### Replay reads and never runs

> A resumed Session and a compaction take the text the model read from the Trace and never run a hook for a past result.

Running it again could give another text: the history would change under the model, and the provider's prompt cache would be lost.

### A hook can't break a result

> A hook that fails, hangs or answers nonsense leaves the model with the text it would have read without that hook.

## Drawbacks
[drawbacks]: #drawbacks

The model waits for the script after every tool call. A careless script can hide what the model needed, and the model can't tell unless the script says what it left out. A changed text is stored beside the original.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **A second hook system with the events of another tool** (the first draft of this document: 18 events, matchers, grants). Nobody asked for the other events, and every later feature of hooks would have to be built twice. An Agent can convert another tool's hooks at import.
- **A new field on the result record.** Every reader of the records would have to learn it. A `hook` record already carries what a hook answered.
- **Shortening in each tool.** A tool can't know which lines of a project's test run are noise.

## Prior art
[prior-art]: #prior-art

Claude Code and Codex run command hooks with JSON on stdin and stdout, and have a point after a tool call that adds feedback. The existing hook points follow the same form.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

None. Not goals: rewriting a call's arguments, changing images, and running hooks from a repository's own configuration.

## Future possibilities
[future-possibilities]: #future-possibilities

A plugin could ship ready hooks for common test runners.

---

## Changes

### v1.0.0

- Initial version: the `tool_result` hook point, how a change is recorded and replayed, and its invariants.
