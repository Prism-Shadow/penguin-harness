# A long Session costs less per turn

- **Date:** 2026-12-22
- **Type:** performance
- **Scope:** `core`, `plugins/goal`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[中文版](2026-12-22-long-session-cost.zh.md)

Three costs that grew with the length of a Session or of a reply no longer do. What the model is sent and what the Trace holds are unchanged.

## Details

- A model request no longer copies the whole conversation first. The copy was made to be able to take a cut-off reply back out of the history; the turn to remove is now found only when a reply is cut off.
- A streamed reply lets go of each event once it has been read. Every event of a reply used to stay in memory until the reply ended.
- The Goal plugin's stop hook, which runs at the end of every Task, reads only the first record of the Trace when the Session has no goal. It used to parse the whole file.
