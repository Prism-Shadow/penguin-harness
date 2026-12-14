# 工具输出与通知行里的网址可以点击

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `ui`, `session`
- **PR:** [#2229](https://github.com/Prism-Shadow/penguin-harness/pull/2229)

[English](2026-12-14-clickable-links-tool-output.md)

对话里纯文字中的网址现在是链接：工具调用的输出、后台任务完成卡与 harness 注入卡展开后的正文，以及中断标记「[已中断]：原因」等通知行（原因里常带服务方或 hook 给出的网址）。此前只有回复、思考过程与摘要的 Markdown 带链接。

- **与回复同一条规则**：网址的起止与回复里的裸 URL 完全一致——只含 ASCII 的 URL 字符，遇到中文或全角标点即止；句末的标点留在链接外；URL 自己开的 `)` 留在链接内。只认 `http://`、`https://` 与 `www.` 开头的网址，不识别路径与邮箱。
- **只在输出落定后**：工具输出接收完毕、淡入结束后才加链接，流式期间保持纯文字。
- **点击相同**：单击、按住 Ctrl 或 ⌘ 单击与右键菜单都与回复中的链接相同，包括桌面应用的**打开链接的方式**设置。
- **外观**：链接使用主题的链接色与下划线，输出的其余部分不变。
- **UI 包使用者**：`LinkedText` 把纯文字中的网址渲染为链接，行为取自最近的 `ProseLinksProvider`（经新增的 `useProseLinkResolver` 读取）。`plain` 格式的 `StreamText` 与 `notice` 样式的 `MessageBubble` 都用它。
