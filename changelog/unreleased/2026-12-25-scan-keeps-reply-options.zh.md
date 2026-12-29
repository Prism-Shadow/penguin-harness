# 扫码连接机器人时，保留已设置的回复方式

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2493](https://github.com/Prism-Shadow/penguin-harness/pull/2493)

[English](2026-12-25-scan-keeps-reply-options.md)

在远程控制里，如果先改了回复方式，再用 QQ 或微信扫码，扫码完成后改动会被还原。例如，已关闭的 Markdown 渲染会重新打开。现在，改动会保留，点「保存」即可生效。
