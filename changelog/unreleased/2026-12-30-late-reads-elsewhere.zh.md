# 读取较慢时，已保存的提示词、Agent 的 MCP 服务器和命令规则不再丢失

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/session`, `library/agent`, `library/project`, `web`
- **PR:** [#2088](https://github.com/Prism-Shadow/penguin-harness/pull/2088)

[English](2026-12-30-late-reads-elsewhere.md)

有三处页面会在返回时重新读取数据，可能像模型页那样，采用上次保存之前的读取结果。已保存的提示词或 MCP 服务器会因此消失，下一次保存还会把它真正删除；命令规则的开关会显示回旧状态，尽管服务器上已是新状态。现在，这些页面也会丢弃保存之前发出的读取结果。
