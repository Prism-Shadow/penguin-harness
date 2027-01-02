# 自带提示的控件内，被截断的文字只显示一个提示

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2427](https://github.com/Prism-Shadow/penguin-harness/pull/2427)

[English](2026-12-22-one-tooltip-per-line.md)

指针停在一行被截断的文字上，而它所在的控件已有自己的提示时（例如后台进程的命令），只打开该控件的提示。为截断文字补全全文的提示不再叠出第二个内容相同的面板。
