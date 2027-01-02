# 只有新回复才会标为未读

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2454](https://github.com/Prism-Shadow/penguin-harness/pull/2454)

[English](2026-12-24-unread-from-first-look.md)

以前在新浏览器里，或在还没打开过任何对话的项目里，所有旧对话都会标为未读；只要打开其中一个，所有标记就会一起消失，真正的新回复也不例外。现在旧对话一开始不带标记，新回复会标为未读，直到你打开那个对话。
