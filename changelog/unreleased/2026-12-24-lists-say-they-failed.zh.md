# 列表加载失败时会直接说明

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `session`, `agent`, `project`, `workspace`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2478](https://github.com/Prism-Shadow/penguin-harness/pull/2478)

[English](2026-12-24-lists-say-they-failed.md)

过去，服务器读不出 Project 列表时，整个应用会一直是灰色占位，服务器恢复后也不会变；读不出 Agent 列表时，侧边栏会说「还没有对话」，其实对话都在；读不出对话的消息时，页面也只有灰色占位，没有任何说明。现在等待约两秒后，页面会在相应的位置说明哪一项加载失败，并提供「重试」按钮。应用也会自动继续读取：服务器一恢复，提示就会消失，并打开原来要看的页面。已经显示的列表，不会因为之后某次读取失败而消失。
