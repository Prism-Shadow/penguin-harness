# Download several plugins at once from the marketplace

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `web`
- **PR:** [#2308](https://github.com/Prism-Shadow/penguin-harness/pull/2308)

[中文版](2026-12-18-parallel-batch-downloads.zh.md)

The marketplace started downloading up to three plugins at a time on this server. As each download finished or was cancelled, the next plugin in the batch started.

**Cancel all** stopped pending downloads and every active download the server could still cancel. Committed installs finished normally. Retrying failed downloads kept the results of the other plugins in the summary.
