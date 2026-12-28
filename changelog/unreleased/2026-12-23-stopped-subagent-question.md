# Stopping a run takes its subagent's question with it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-stopped-subagent-question.zh.md)

When you stopped a run whose subagent waited for your approval, the question stayed on screen with working buttons. Allowing it ran nothing. The question now closes with the run, on every page and in the terminal, and answering it late returns `404`.

## Details

- The same holds when only the subagent is stopped. A subagent in the background is not stopped with its parent, so its question stays.
- A new server event, `approval_closed`, names the call. It is also sent when a run is stopped at a question of its own.
- `ApproveFn` receives a `signal` as its third argument for a subagent's call. It aborts when the question needs no answer any more, so that a host can take it back.
- The subagent's steps read "Stopped" at once. Before, they read "Running", with a clock that counted on until the page was reloaded, and "Done" after that. A subagent whose run failed reads "Run failed" there.
