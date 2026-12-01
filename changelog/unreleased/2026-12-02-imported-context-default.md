# An imported model carries the context default its dialog promises

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `web`, `library/model`
- **PR:** [#2020](https://github.com/Prism-Shadow/penguin-harness/pull/2020)
- **Issue:** [#2019](https://github.com/Prism-Shadow/penguin-harness/issues/2019)

[中文版](2026-12-02-imported-context-default.zh.md)

Adding a group by importing an endpoint's whole model listing ([#368](https://github.com/Prism-Shadow/penguin-harness/pull/368)) wrote each row bare: `contextWindow` stayed empty, and since that path never passed through the add-model dialog's save, the fill that gives a blank custom model its 1,000,000-token default never ran. The persisted entries therefore had no `context_window` at all — and every consumer of an unknown window fell back to the 128000 assumption: the composer's context gauge read the model at 128k, and the compaction derivation capped the seeded threshold at 112000, so a large-window imported model compacted roughly 9x earlier than the same model added by hand, while the edit dialog's placeholder said `Defaults to 1000000 if empty`.

The default now travels on the row itself: `importedRow` filled `CUSTOM_CONTEXT_DEFAULT`, moved into its own module beside the two flows that add custom models, so the import and the dialog cannot drift apart. Pricing and the display name stayed empty, as before — those are hand-curated fields, and the default is the app's own, not a number taken from the endpoint.
