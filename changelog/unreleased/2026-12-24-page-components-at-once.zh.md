# Agent 写应用页面之前就能查到组件

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `agent-development`, `ui`

[English](2026-12-24-page-components-at-once.md)

`penguin-plugin` Skill 现在自带一份组件清单，列出应用页面常用的组件及其属性、图标名称和 `--ui-*` 变量。插件一装到 Agent 上，这份清单就在磁盘上了。以前要等页面第一次加载之后，属性说明才会写到磁盘上，Agent 动笔之前只能到别处去找。

服务器还在加载应用时，这个 Skill 的检查脚本不再等 30 秒就放弃。它每 15 秒提示一次“Still loading”，每个请求最多等 5 分钟。
