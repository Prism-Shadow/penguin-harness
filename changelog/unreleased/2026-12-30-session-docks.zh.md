# 对话右栏可以拖得更宽，底栏横跨对话和右栏

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/session`, `library/model`, `packages/ui`, `packages/web`
- **PR:** [#2354](https://github.com/Prism-Shadow/penguin-harness/pull/2354)

[English](2026-12-30-session-docks.md)

为对话留出空间后，右栏可以拖到超过窗口一半的宽度。底栏横跨对话和右栏，终端可以用满两栏下方的空间。

点击移动按钮可把整栏移到底部，也可拖动单个标签。底栏已有终端时，移入的应用可以和终端来回切换。

远程对话断连时，应用中心和本机应用仍可使用。断线提示只显示在该对话的输入框和工具面板上。

右栏较窄时，操作按钮换行，模型库搜索框也随栏宽收窄。
