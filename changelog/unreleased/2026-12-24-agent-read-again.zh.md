# 读取失败的 Agent 可以重试

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/agent`

[English](2026-12-24-agent-read-again.md)

服务器读取 Agent 失败时，页面以前只显示错误，没有可以按的按钮。现在有**重试**按钮；再次读取期间，按钮留在原处，键盘焦点也不会丢失。
