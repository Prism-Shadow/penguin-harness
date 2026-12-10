# A disposed server stops writing `$PENGUIN_HOME/docs`

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `server`, `library/docs`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-10-docs-sync-stops-on-dispose.zh.md)

The background `$PENGUIN_HOME/docs` sync now checks before every file whether the generation that started it has been disposed, and stops there. A sync cut short leaves its managed-files marker absent or marked degraded, so the next one writes the whole tree again. `docsSyncSettled(root)` resolves once no sync of a root's docs is running or queued; the server's shutdown awaits it, capped at one second, before it releases the data root, and the server test helpers await it before they delete or measure a test's data root. Before, a sync went on writing after its server was disposed, which made five server tests fail whenever a docs bundle was built, as in v0.2.22's npm publishing job.
