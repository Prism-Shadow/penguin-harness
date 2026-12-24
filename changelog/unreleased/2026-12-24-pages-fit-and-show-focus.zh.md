# Agent 做的页面在手机上不再超宽，用键盘时看得出走到了哪里

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `library/ui-rules`, `plugins/software-development`, `plugins/agent-development`

[English](2026-12-24-pages-fit-and-show-focus.md)

在 Agent 做的应用里，下拉选择框的宽度等于最长的那一项。只要有一个名字很长，它就会伸出手机屏幕，整个页面跟着左右滚动。现在它不会超出页面。

## 细节

- 给 Agent 的指南补上三点：`--ui-focus-ring` 的值是整条线，不是颜色，写错了控件就没有焦点框；给滚动条留的位置要放在滚动的那一块上，放在整个页面上，打开对话框时旁边会露出一条亮边；用户输入的内容不能悄悄改掉或截断。
- 源码检查会指出把 `--ui-focus-ring` 当颜色用的写法。
- 页面自己给选择框定的宽度优先；表格里的选择框宽度不变。
