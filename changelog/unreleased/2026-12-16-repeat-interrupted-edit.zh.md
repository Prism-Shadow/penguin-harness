# 中断后可多次点击「修改」

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/session`

[English](2026-12-16-repeat-interrupted-edit.md)

修复了中断后「修改」只能点一次的问题。每次点击都会把原消息放在当前草稿前面，按钮只在回填期间暂时禁用。
