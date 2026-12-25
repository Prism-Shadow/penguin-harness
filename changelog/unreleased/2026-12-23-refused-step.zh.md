# 被拒绝的步骤会如实显示，不再写成“运行完毕”

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2344](https://github.com/Prism-Shadow/penguin-harness/pull/2344)

[English](2026-12-23-refused-step.md)

一段运行里的工具调用全部被拒绝时，折叠行原来显示“✓ 运行完毕 1 步”，像是命令已经执行过。现在折叠行显示“已拒绝”，知道是谁拒绝的就一并写出，运行中和刷新页面后都一样。只有部分调用被拒绝时，会在步数后面写明：“3 步，其中 1 步被拒绝”。

没有记录是谁拒绝的，只显示“已拒绝”；原来会显示“已拒绝 · 自动”，即使刷新前是用户自己拒绝的也一样。
