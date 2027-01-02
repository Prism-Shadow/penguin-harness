# 停止后，排队的消息按原来的顺序回到输入框

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2394](https://github.com/Prism-Shadow/penguin-harness/pull/2394)

[English](2026-12-23-queued-messages-order.md)

修复了停止运行后，排队的消息回到输入框时顺序颠倒的问题。现在它们按输入的先后排列，放在输入框已有文字的前面。
