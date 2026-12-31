# Closing a window right after typing keeps the last words

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2389](https://github.com/Prism-Shadow/penguin-harness/pull/2389)

[中文版](2026-12-23-typed-text-on-close.zh.md)

What you type was saved a moment after the last key. A window closed before that lost the last words, and a short message altogether. Every key is now saved at once, in a new chat, in an open one and in a company's channel. A parked draft is saved once you pause, and as the window closes.
