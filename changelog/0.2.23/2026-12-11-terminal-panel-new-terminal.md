# Terminal panel: with no shell left, one New terminal button, however the panel was opened

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `terminal`, `web`
- **PR:** [#2158](https://github.com/Prism-Shadow/penguin-harness/pull/2158)

[中文版](2026-12-11-terminal-panel-new-terminal.zh.md)

A terminal panel opened through a Session tool entry used to keep an empty tab strip over a blank body once its last shell was closed or exited. Every terminal panel with no shell now looks the way the browser panel does with no page: the tab strip goes and the panel shows one centred **New terminal** button, which starts a shell in the conversation's Workspace on its machine.
