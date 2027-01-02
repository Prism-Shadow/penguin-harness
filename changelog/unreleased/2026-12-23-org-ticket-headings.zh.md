# 工单保留写在自带标题下面的文字

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `organization`
- **PR:** [#2456](https://github.com/Prism-Shadow/penguin-harness/pull/2456)

[English](2026-12-23-org-ticket-headings.md)

组织工单的目标、验收标准或结果里自带 `## ` 标题时，保留了全部文字。

## 细节

- 目标、验收标准或结果里输入的标题，例如 `## Background`，在工单文件里存成了 `\## Background`，工单里仍按输入的样子显示。以前这样的标题下面的内容会从工单里消失。
- `penguin org ticket create --body-file` 传入带标准标题的文件时，每个标题各填了自己的一节。以前下一次写入这张工单就会抹掉验收标准和结果。
- 标准的一节在工单文件里出现多次时，保留了每一次的文字。以前只保留最后一次。
