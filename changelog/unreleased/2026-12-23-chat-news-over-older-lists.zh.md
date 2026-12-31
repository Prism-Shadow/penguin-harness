# 列表重新加载时，对话的新名称和新状态不再变回去

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2391](https://github.com/Prism-Shadow/penguin-harness/pull/2391)

[English](2026-12-23-chat-news-over-older-lists.md)

如果侧边栏正在读取列表，而对话恰好在这时改名、开始运行、运行结束、归档或开始等待审批，侧边栏以前可能显示它之前的样子，直到下次重新加载。现在会保留较新的内容。连续修改同一个对话的两项设置，两项都会保留，与哪一项最后保存完成无关。
