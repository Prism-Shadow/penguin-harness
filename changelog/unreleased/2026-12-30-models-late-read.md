# A saved model stays saved when the page was just opened again

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/model`, `web`
- **PR:** [#2088](https://github.com/Prism-Shadow/penguin-harness/pull/2088)

[中文版](2026-12-30-models-late-read.zh.md)

Coming back to the Models page reads its table again. A change saved before a slow answer arrived was replaced on the page by the old value, and the next save wrote that old value back. An answer asked for before a save is now dropped.
