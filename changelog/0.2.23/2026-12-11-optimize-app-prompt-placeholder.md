# The Optimize App prompt puts the requirement on its own line

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2173](https://github.com/Prism-Shadow/penguin-harness/pull/2173)

[中文版](2026-12-11-optimize-app-prompt-placeholder.zh.md)

The prompt that **Optimize App** fills in used to bury `<Enter your requirements>` in the middle of its first sentence, where it was easy to miss. It now ends the instruction with "What to optimize:" and puts the placeholder on a line of its own, the way **Build New App** already does. The example stays below it.
