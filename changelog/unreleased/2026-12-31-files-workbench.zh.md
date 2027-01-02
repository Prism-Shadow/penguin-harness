# 在文件浏览中直接用已安装的 Workbench 预览文件

- **Date:** 2026-12-31
- **Type:** feature
- **Scope:** `library/workspace`, `library/workbench`
- **PR:** [#2623](https://github.com/Prism-Shadow/penguin-harness/pull/2623)

[English](2026-12-31-files-workbench.md)

在会话中选择文件时，如果当前 Agent 恰好有一个已启用的 Workbench 页面支持该扩展名，文件会直接在原位打开。点「原件」可查看原文。没有匹配页面、多个页面匹配或文件有未保存的编辑时，仍使用内置预览。

预览页面在独立站点运行，只接收所选文件的只读副本，不能通过宿主 SDK 写回。
