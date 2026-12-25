# 打开第二个窗口时输入的文字不再丢失

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2476](https://github.com/Prism-Shadow/penguin-harness/pull/2476)

[English](2026-12-24-typed-words-two-windows.md)

另一个窗口还在打开时，在当前窗口输入的未发送消息可能会在下次刷新后消失，或者变回更早的内容。现在，新打开的窗口不会改动同一浏览器的其他窗口在此期间输入或修改的内容，设置也一样。每个窗口里等待发送到账户的修改现在都会记住，其中某个窗口关闭后也一样。
