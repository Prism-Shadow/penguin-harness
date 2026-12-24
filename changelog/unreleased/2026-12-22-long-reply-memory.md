# A long reply holds less memory, and a Task ends without reading the whole Trace

- **Date:** 2026-12-22
- **Type:** performance
- **Scope:** `core`, `plugins/goal`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[中文版](2026-12-22-long-reply-memory.zh.md)

Two costs that grew with the length of a reply or of a Session no longer do. What the model is sent and what the Trace holds are unchanged.

## Details

- A streamed reply lets go of each event once it has been read. Every event of a reply used to stay in memory until the reply ended: 54 MB near the end of a reply of 100,000 pieces, now 3 MB.
- The Goal plugin's stop hook, which runs at the end of every Task, reads only the first record of the Trace when the Session has no goal. It used to parse the whole file, 0.12 seconds more for a Trace of 20 MB. Agents that have the hook are offered the new version, `2026.12.22.1`.
