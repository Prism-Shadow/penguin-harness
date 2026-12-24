# Agent 做完应用会先自己看一遍

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `agent-development`, `software-development`

[English](2026-12-24-look-at-the-drawn-page.md)

Agent 为你做应用时，现在会用一条命令把页面按你将看到的样子画出来，并指出哪里有问题：指针移上去文字就消失的按钮、在手机上超出屏幕的列表、浅得看不清的文字。Agent 修好这些问题后才会交付。

## 细节

- penguin-plugin Skill 中的 `look.mjs` 会以宽、窄、矮三种尺寸，在浅色和深色下绘制页面，并检查指针悬停、按 Tab 切换焦点和输入内容时的情况。每个问题占一行：在哪里、差多少、该怎么改。看一遍大约需要半分钟。
- 它使用已安装的 Chrome、Edge 或 Chromium，不会安装任何东西。如果没有浏览器，或者沙箱关闭了网络，它会如实说明，Agent 也会告诉你还没有人看过画出来的页面。
- 加上 `--do <file.js>`，可以先在页面中填入记录或打开对话框；加上 `--url <address>`，可以查看 PenguinHarness 之外的页面。
- 如果某个输入框悄悄改动或截断了你输入的内容，它会指出来。
- 应用和网页的编写指南改为使用这条命令，不再要求 Agent 自己编写浏览器脚本来做这件事。
