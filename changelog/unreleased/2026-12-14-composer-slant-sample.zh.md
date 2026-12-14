# Console 与 Doodle 主题下，输入框的斜体重新倾斜

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-14-composer-slant-sample.md)

输入框的 Markdown 高亮只在测得当前字体的斜体与正体等宽时才让斜体倾斜。此前用于测量的样本含希腊与西里尔字母，内置字体不含这些字母，便回退到系统字体；Linux 上这类字体常自带真斜体，于是 Console 与 Doodle（在 Chromium 中）虽然自身字体可以安全倾斜，斜体仍保持直立。样本现在只含拉丁字母、数字与标点：Console 与 Doodle 在 Chromium 与 WebKit 中都会倾斜斜体；以这类回退字体显示的希腊或西里尔字母斜体，可能与光标略有偏差。主题自身字体带真斜体时，斜体仍保持直立。
