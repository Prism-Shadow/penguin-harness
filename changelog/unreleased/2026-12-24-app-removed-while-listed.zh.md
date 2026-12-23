# 应用中心加载期间移除的应用，不再显示为出错

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`

[English](2026-12-24-app-removed-while-listed.md)

服务器还在加载 Agent 的其他应用时，如果移除了某个应用，应用中心可能会再显示它一次，并提示找不到文件。现在列表里不会再出现这个应用。
