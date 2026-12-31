# Let a stop hook tell the reader something

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/messaging`, `packages/amsp`, `packages/web-plugin`, `packages/web`, `packages/cli`
- **PR:** [#2609](https://github.com/Prism-Shadow/penguin-harness/pull/2609)

[中文版](2026-12-30-hook-views.zh.md)

- A stop hook that puts a `notice` in its `output` tells the reader something: the Web App shows it as Markdown in a row of its own, below the reply; the command line prints it; messaging sends it as a separate message, also for a binding that sends only the final reply. The model never sees it.
- **A plugin can draw that row.** The new slot `ChatModule.hookViews` takes a component for the hooks of one name. It gets the whole `output` and the conversation, and can put text in the message box. Plugins loaded at run time can fill the slot too.
- When no plugin draws it, or its component fails, the `notice` shows.
