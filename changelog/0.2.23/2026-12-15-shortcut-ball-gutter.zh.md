# Web：快捷方式悬浮球不再遮挡对话内容

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `library/session`, `web`
- **PR:** [#2248](https://github.com/Prism-Shadow/penguin-harness/pull/2248)

[English](2026-12-15-shortcut-ball-gutter.md)

窗口宽 1024px 时，对话右缘的「快捷方式」悬浮球会压在消息列上，挡住待审批卡片和消息气泡的右缘。现在悬浮球显示期间，消息列为它让出右侧槽位。

## 细节

- 消息列右缘距对话正文右缘至少 112px：悬浮球距右缘 32px，直径 56px，另留 24px 间隔。球下方的小字也在这个槽位内。
- 只加大右侧内边距，且只补足居中消息列自身边距不够的部分。1440px 时布局不变，消息列仍与输入区居中对齐；1024px 时消息列在悬浮球左侧结束。
- 手机断点以下不留槽位，悬浮球仍和以前一样浮在正文右缘之上。
- 右侧停靠栏打开或悬浮球被隐藏后，消息列恢复原来的宽度。
- 对话大纲刻度条按消息列实际的左侧边距判断是否放得下。
- 设计：[penguin-harness-design #721](https://github.com/Prism-Shadow/penguin-harness-design/pull/721)。
