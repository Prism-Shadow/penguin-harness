# 导出的 PowerPoint 文件保留分行和列表

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `plugins`
- **PR:** [#2463](https://github.com/Prism-Shadow/penguin-harness/pull/2463)

[English](2026-12-23-slides-powerpoint-lines.md)

Slides 导出 PowerPoint 时，幻灯片文字的每一行仍然单独成行。

## 细节

- 每一行、标题和列表项都导出为单独的段落。以前「一」「二」两项的列表导出后变成「一二」。
- 项目符号列表和编号列表带上各自的符号和编号。
- 表格单元格里的文字同样处理。
