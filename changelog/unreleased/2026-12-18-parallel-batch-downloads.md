# Download several plugins at once from the marketplace

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `web`
- **PR:** [#2308](https://github.com/Prism-Shadow/penguin-harness/pull/2308)

[中文版](2026-12-18-parallel-batch-downloads.zh.md)

Marketplace batches gained support for up to three simultaneous plugin downloads on this server. As each download finished or was cancelled, the next plugin in the batch started.

The download panel now shows each plugin’s name and transfer size. Hovering over a name reveals the full package identifier. The stop button beside a plugin cancels just that download.

**Cancel all** stopped pending downloads and every active download the server could still cancel. Committed installs finished normally. Retrying failed downloads kept the results of the other plugins in the summary.
