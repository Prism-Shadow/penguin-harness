# `penguin session ls` 中的中文标题与英文标题占同样宽度

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `cli`, `library/cli`, `library/agent`, `browser-automation`
- **PR:** [#2052](https://github.com/Prism-Shadow/penguin-harness/pull/2052)

[English](2026-12-04-cli-list-zh-column-width.md)

`penguin session ls` 改为把过长的标题截到 40 个终端列宽，`penguin agent ls` 把描述截到 60 个列宽，`penguin browser tabs` 把页面标题截到 60 个列宽。此前按字符数截断，中文标题保留 40 个字、占 80 列，整张表超出 120 列宽的窗口后折行。英文标题的截断位置不变。

CLI 表格改为把每个 emoji 都按两列计算。此前 `🚀`、`✅` 这类 emoji 只算一列，`👨‍💻` 这类 ZWJ 组合算三列，带 emoji 的单元格会把后面的列挤歪。截断也不再把 emoji 组合拆开。
