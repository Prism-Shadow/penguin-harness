# A conversation deleted on a full disk does not come back empty

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2422](https://github.com/Prism-Shadow/penguin-harness/pull/2422)

[中文版](2026-12-23-delete-on-full-disk.zh.md)

Deleting a conversation on a full disk could fail halfway. Its files were gone, but another program had taken their room before the database could delete the entry. The page showed an internal error, and an empty conversation stayed in the list.

## Details

- The conversation now counts as deleted once its files are gone. It takes no new message, and its entry goes by itself as soon as there is room; PenguinHarness tries every three seconds. Until then a reload can still show it.
- If PenguinHarness ends before there is room, the empty conversation is still there after the next start, and can be deleted again.
