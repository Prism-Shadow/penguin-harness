# 输入法组词时按 Esc，只取消组词，列表不关

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[English](2026-12-23-escape-while-composing.md)

用 Esc 取消还没打完的拼音时，`/agent` 的 Agent 列表不再关闭，Agent 搜索不再清空，新建 API key 不再取消，频道的 `@` 列表也不再关闭。组词时，`@` 列表里的方向键用来选输入法的候选词。
