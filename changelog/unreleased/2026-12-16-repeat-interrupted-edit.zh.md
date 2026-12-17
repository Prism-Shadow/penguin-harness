# 中断后可多次点击「修改」

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2289](https://github.com/Prism-Shadow/penguin-harness/pull/2289)

[English](2026-12-16-repeat-interrupted-edit.md)

修复了中断后「修改」只能点一次的问题。每次点击都会把原消息放在当前草稿前面，按钮只在回填期间暂时禁用。手机上，如果「重试」和「修改」会被快捷方式悬浮球遮挡，两个按钮会一起换到下一行。
