# 对话页加载时打开的对话框不会再自己关掉

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2491](https://github.com/Prism-Shadow/penguin-harness/pull/2491)

[English](2026-12-25-chat-keeps-open-dialog.md)

以前在对话列表还没加载完时打开「新建 Project」或「Project 设置」，过一会儿它可能会自己关掉。现在页面照常进入最近的对话或新对话，对话框保持打开。
