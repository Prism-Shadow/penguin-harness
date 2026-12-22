# An imported model carries the context default its dialog promises

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `web`, `library/model`
- **PR:** [#2020](https://github.com/Prism-Shadow/penguin-harness/pull/2020)
- **Issue:** [#2019](https://github.com/Prism-Shadow/penguin-harness/issues/2019)

[中文版](2026-12-02-imported-context-default.zh.md)

Models added by importing an endpoint's model listing in the add-group dialog ([#368](https://github.com/Prism-Shadow/penguin-harness/pull/368)) were written with a context window of 1,000,000 tokens, the default the add-model dialog already wrote for a custom model left blank. Before, an imported entry carried no `context_window` at all, so the composer's context gauge and compaction read it at the 128000 unknown-window assumption. Pricing and the display name stayed empty, as before. Entries imported earlier were left as they were; saving one from its edit dialog fills the default.
