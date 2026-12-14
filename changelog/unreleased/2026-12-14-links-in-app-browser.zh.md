# 桌面应用：单击对话里的网页链接，在内置浏览器中打开

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `browser-automation`, `web`, `session`, `cli`
- **PR:** [#2211](https://github.com/Prism-Shadow/penguin-harness/pull/2211)

[English](2026-12-14-links-in-app-browser.md)

在桌面应用里单击对话中的网页链接（回复、思考过程与压缩摘要中的链接），现在会在内置浏览器的新标签页中打开：该对话的停靠栏切到浏览器面板，对话停在原处，读完页面点一下对话即可接着工作。此前这类单击一律交给系统浏览器。

- **设置**：浏览器自动化插件设置页的**打开链接的方式**——**应用内浏览器**（缺省）或**系统默认浏览器**。单击即生效，随账号保存（`ui_prefs.browserLinks`，只经新增的 `PUT /api/builtin-browser/links` 写入；`GET /api/builtin-browser/status` 以 `links` 带出）。这一行只在桌面应用、且 Agent 使用内置浏览器时出现。
- **总是交给系统浏览器的情况**：按住 Ctrl 或 ⌘ 单击、中键单击；Agent 使用你自己的 Chrome 或浏览器插件没有运行时的任何单击；浏览器窗口里的所有链接（照旧在新标签页打开）。链接右键菜单与浏览器溢出菜单里的**在系统浏览器中打开**保持不变。
- **你的页面，不是 Agent 的**：从对话链接打开的标签页（单击，或菜单的**在内置浏览器中打开**）记为用户的页面（标签页的 `userPage`）。它像其他标签页一样显示在面板里，但 Agent 不指定标签页的命令继续作用于 Agent 自己的标签页，没有时新开一个，不会落到你的页面上。它不在 Agent 本轮的操作权里，Agent 操作别的标签页时，你在自己的页面上照常阅读、操作，无需接管。`penguin browser tabs` 等标签页列表把它标为 `[用户]`。Agent 按 id 操作它或切换到它之后，它即成为普通标签页。
- **插件**：`ChatModule.linkActions` 的投稿可以带 `open(href)`：消息流里网页链接的无修饰单击会先问它，它打开了链接即答 true。
