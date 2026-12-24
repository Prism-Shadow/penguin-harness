# 打不开的页面不再像是还在加载

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `agent`, `organization`, `web`

[English](2026-12-24-no-grey-title-beside-a-failure.md)

Agent 或公司概览读取失败时，错误信息上方原本显示名称的位置可能还留着灰色占位条。现在标题会先显示「Agent 设置」或「概览」，读到名称后再换成名称。服务器读取 Agent 失败时，页面提供「重试」按钮；再次读取期间，按钮留在原处，键盘焦点也不会丢失。
