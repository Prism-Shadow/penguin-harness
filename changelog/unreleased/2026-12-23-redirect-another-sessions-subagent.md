# Another Session can redirect a subagent in one call

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/platform`, `core`
- **PR:** [#2445](https://github.com/Prism-Shadow/penguin-harness/pull/2445)

[中文版](2026-12-23-redirect-another-sessions-subagent.zh.md)

`input_subagent` with `abort` and a `prompt` stops a subagent's current run and starts a new one with that prompt. When the subagent was driven by another Session than the caller's, or was open as a Session of its own, the run was stopped but the prompt was refused with "The original run is still stopping". The call now waits for the stopped run to end, and the prompt then runs, as it already did for a parent's own subagent.

## Details

- The wait has no time limit; stopping the calling Task ends it, and the prompt is then not sent.
- Moving the call to the background no longer drops its prompt.
- If the caller loses access to the Project, or the subagent is being deleted, while the run stops, the prompt is refused.
