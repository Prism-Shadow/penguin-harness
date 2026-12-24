# The browser suite describes today's app again

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `web`
- **PR:** [#2432](https://github.com/Prism-Shadow/penguin-harness/pull/2432)

[中文版](2026-12-22-browser-suite.zh.md)

- The browser specs that described earlier versions of the app now follow the current one: the conversation list's groups, the menus and pickers, request errors, compaction rows, currency, thinking levels, a workbench's settings, uninstalling from a machine, and the docks.
- `page-workspace.spec.mjs` no longer has its test of a terminal's row under Apps; a conversation's terminals are not listed there. `outline.spec.mjs` leaves the pinned heads to `sticky-rows.spec.mjs`.
- `scroll-follow-bounce.spec.mjs` streams each reply until the spec has read it, and the specs that read the clipboard wait for the copy.
- `api-socket.mjs` can answer and delay the calls a page makes over its API socket. `packages/web/e2e/README.md` says what a spec has to expect of the app.
