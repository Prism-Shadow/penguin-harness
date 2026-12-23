# 从「临时」列表移除的会话，刷新后不再回来

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/organization`, `library/session`
- **PR:** [#2429](https://github.com/Prism-Shadow/penguin-harness/pull/2429)

[English](2026-12-22-temporary-list-reload.md)

公司模式下，用 ✕ 或「全部关闭」把正在查看的会话移出侧栏「临时」列表后，刷新页面不会再把它加回来。从工单或链接重新打开该会话时，仍会照常列入。
