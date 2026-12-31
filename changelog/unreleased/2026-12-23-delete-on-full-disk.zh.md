# 磁盘已满时删除的对话不会再变成空对话

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2422](https://github.com/Prism-Shadow/penguin-harness/pull/2422)

[English](2026-12-23-delete-on-full-disk.md)

磁盘已满时，删除对话可能只完成一半：文件已经删除，页面却显示内部错误，列表里留下一个空对话。现在文件删除之后，对话就算已删除，一有空间，条目就会自动删除。如果 PenguinHarness 在此之前结束，这个空对话仍在，可以再次删除。
