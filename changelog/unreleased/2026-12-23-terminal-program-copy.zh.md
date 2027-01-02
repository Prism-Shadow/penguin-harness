# 终端里的程序复制的内容会进入剪贴板

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/terminal`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2387](https://github.com/Prism-Shadow/penguin-harness/pull/2387), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-23-terminal-program-copy.md)

以前，终端里的程序复制的文字不会进入剪贴板，例如 tmux 的复制模式，以及远程连接中的 Neovim。Neovim 复制时还会清空剪贴板，你之前复制的内容也就丢了。现在文字会正常写入剪贴板；无法识别的复制请求不会改动剪贴板。

程序可以复制，但不能读取剪贴板。
