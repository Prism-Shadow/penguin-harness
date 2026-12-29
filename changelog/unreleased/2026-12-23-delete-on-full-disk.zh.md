# 磁盘已满时删除的对话不会再变成空对话

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2422](https://github.com/Prism-Shadow/penguin-harness/pull/2422)

[English](2026-12-23-delete-on-full-disk.md)

磁盘已满时，删除对话可能只完成一半：对话的文件已经删除，但在数据库删除对应条目之前，腾出的空间已被别的程序占用。页面显示内部错误，列表里留下一个空对话。

## 细节

- 现在，文件删除之后，对话就算已删除。它不再接收新消息；一有空间，条目就会自动删除，PenguinHarness 每三秒尝试一次。在此之前，刷新页面后可能仍会看到它。
- 如果 PenguinHarness 在有空间之前结束，下次启动后这个空对话仍在，可以再次删除。
