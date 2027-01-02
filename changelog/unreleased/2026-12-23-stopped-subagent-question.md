# Stopping a run takes its subagent's question with it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-stopped-subagent-question.zh.md)

When you stopped a run whose subagent waited for your approval, the question stayed on the page with working buttons, and allowing it ran nothing. The question now closes with the run, on every page, and a late answer returns `404`. The same holds when only the subagent is stopped; a subagent in the background goes on, and so does its question.

## Details

- A new server event, `approval_closed`, names the question. `ApproveFn` receives a `signal` as its third argument, which aborts when the run that asked is stopped.
- The steps of a stopped subagent read "Stopped" at once, and those of a failed one "Run failed". They read "Running" until a reload, and "Done" after it.
