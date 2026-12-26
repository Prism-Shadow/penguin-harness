# 「优化已有应用」的提示词把需求单独放一行

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2173](https://github.com/Prism-Shadow/penguin-harness/pull/2173)

[English](2026-12-11-optimize-app-prompt-placeholder.md)

「优化已有应用」填入的提示词原来把 `<输入你的需求>` 夹在第一句中间，很容易看漏。现在指令以「要优化的内容：」结尾，占位符单独占一行，和「构建新应用」一致；示例仍在下方。
