# 关闭的临时对话刷新后不再出现

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2448](https://github.com/Prism-Shadow/penguin-harness/pull/2448)

[English](2026-12-23-closed-temporary-chats-stay-closed.md)

公司模式下，从侧栏「临时」分组关闭的对话，如果当时正开着，刷新页面后又会出现。现在它会保持关闭，直到你再次打开它（例如从工单打开）或返回到它，这时会立即重新列出。此前，关闭后紧接着再次打开的对话不会出现在分组里，要刷新页面才会出现。打开已在列表中的对话时，它的位置也不再跳到最上面。
