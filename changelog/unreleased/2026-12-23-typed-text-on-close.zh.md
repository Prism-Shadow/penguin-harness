# 输入后立即关闭窗口，不再丢失最后几个字

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2389](https://github.com/Prism-Shadow/penguin-harness/pull/2389)

[English](2026-12-23-typed-text-on-close.md)

以前输入的内容要在停下片刻后才保存。如果在这之前关闭窗口，最后几个字就会丢失，较短的消息甚至全部丢失。现在每次按键都会立即保存，新对话、已有对话和公司频道都是如此；暂存的草稿在你停下时保存，关闭窗口时也会保存。
