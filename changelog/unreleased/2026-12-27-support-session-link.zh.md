# 在客服和 AI PPT 里查看对话费用

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins/penguin-support`, `plugins/use-bento-slides`, `library/workbench`, `library/session`, `packages/web`

[English](2026-12-27-support-session-link.md)

客服的问题状态旁和 AI PPT 的对话栏里新增了原对话的链接和累计费用。金额包括从其他窗口继续这段对话的费用，不是整个应用或文稿的花费。开始新对话后，旧费用就会消失。已归档的对话只有在你主动取消归档后才会回到侧栏。

单独打开工作台时，点击链接会在新标签页显示原对话，编辑器里没发出去的文字还在。从应用中心进入时，对话仍在当前标签页打开。

从指定机器的链接打开对话时，取消归档和查询费用都会发往那台机器。修复了智能体列表加载较晚时请求发往本机，以及取消归档后仍要刷新才看得到原文的问题。

## 工作台页面

工作台页面可以用 `bindSessionLink(link, sessionId, locale)` 显示当前智能体的对话链接，也可以用 `followSessionLink(sessionId, onChange)` 订阅数据。费用按用户选择的币种显示，有未计价的用量时会标明。
