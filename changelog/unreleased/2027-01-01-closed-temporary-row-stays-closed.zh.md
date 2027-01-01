# 从「临时」分组移除的会话，刷新后不再回来

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `organization`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[English](2027-01-01-closed-temporary-row-stays-closed.md)

公司模式下，正在查看的会话从侧栏「临时」分组移除后，刷新页面又会出现，点「全部关闭」之后也是如此。现在刷新不会再把它加回来；重新打开这场会话时仍会列入。
