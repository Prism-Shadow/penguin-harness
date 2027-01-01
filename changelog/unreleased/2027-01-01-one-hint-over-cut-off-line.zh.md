# 被截断的文字只显示一个提示

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[English](2027-01-01-one-hint-over-cut-off-line.md)

有些被截断的文字由外层的 `<Tooltip>` 提供提示，例如会话后台进程列表里的长命令。指针停在上面时，会叠着弹出两个相同的提示，现在只弹出一个。

## 细节

- 标有 `data-tooltip-owned` 的元素，其内部任何位置都不再附加截断文字的提示。此前只检查这行文字本身，以及指针与这行文字之间的元素。
