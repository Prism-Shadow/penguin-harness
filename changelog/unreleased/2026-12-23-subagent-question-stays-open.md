# A subagent's question stays open when the subagent moves to the background

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-subagent-question-stays-open.zh.md)

A subagent that waited for your approval was refused as soon as you sent it to the background, and also after its parent had waited about five minutes for it. The refusal was recorded as "denied by user", and the question stood there again after a reload. The question now stays open until you answer it, and an approval runs the command.

## Details

- It waits for you even if you have changed the approval mode since. The new mode applies from the next call.
- The question is asked once, so a messaging bridge no longer sends a second notice for it.
- The parent's call still returns after five minutes, or at its own `yield_time_ms`; only the subagent goes on waiting.
