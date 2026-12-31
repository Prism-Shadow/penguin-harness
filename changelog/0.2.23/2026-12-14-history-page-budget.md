# History: a page stays within its byte budget inside one Task and with large subagents

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `trace`, `web`, `session`, `amsp`, `docs`
- **PR:** [#2209](https://github.com/Prism-Shadow/penguin-harness/pull/2209)
- **Issue:** [#2197](https://github.com/Prism-Shadow/penguin-harness/issues/2197)

[中文版](2026-12-14-history-page-budget.zh.md)

A conversation of one prompt whose Task ran long and spawned large subagents could no longer be opened: the history page was one unit, every subagent was expanded into it, and serializing it threw `RangeError: Invalid string length`, shown as 「历史消息加载失败：Internal server error.」. A history page is now bounded however the conversation is shaped.

## Details

- **One Task is split at its steps.** When the newest Task of a page alone passes the byte budget, the page holds its newest steps instead: a step starts at a `request_begin` that carries the previous request's tool outputs, so a tool call and its output are never apart, and compaction spans are never cut. The page's cursor resumes at that step, and its `page` envelope carries the new `taskStartedAt`, when the Task began. `units` counts only the Tasks that begin inside the page, and `prior.apiMs` / `prior.toolMs` include the Task's time before the cut.
- **Subagents count against the page.** A `subagent` pointer is expanded only when the child's whole subtree still fits the 4 MiB page cap; otherwise the pointer record stays and the child's tokens are added to `prior.subagentTokens`. The Web App binds such a pointer to its `run_subagent` card, which shows the usual subagent row; opening it reads that child's own history in pages in the subagents panel.
- **The Web App carries a split Task across pages.** The page that starts partway into a Task opens it from `taskStartedAt`, so its elapsed time is the whole Task's, and the page before it leaves the Task open rather than drawing a second stats row.
- **A hard cap on every history answer.** A full read (`GET /messages` without parameters, or the `history` stream's full form) stops once it passes 256 MiB and answers `413` `history_too_large` (the stream's `error` event carries the same code); the Web App shows a readable message for it.
- **Repeat reads skip large subagents.** What each subagent subtree adds up to (its tokens, and its size when expanded) is kept while none of its Trace files changes size, so later pages do not read those Traces again.
- The server API and AMSP docs describe the new rules, and the page budgets are settable on the trace service for tests.
