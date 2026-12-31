# A conversation deleted on a full disk does not come back empty

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2422](https://github.com/Prism-Shadow/penguin-harness/pull/2422)

[中文版](2026-12-23-delete-on-full-disk.zh.md)

Deleting a conversation on a full disk could fail halfway: its files were gone, an internal error appeared, and an empty conversation stayed in the list. It now counts as deleted once its files are gone, and its entry goes as soon as there is room. If PenguinHarness ends before that, the empty conversation is still there and can be deleted again.
