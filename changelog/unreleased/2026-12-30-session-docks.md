# More room for apps beside and below a conversation

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/session`, `library/model`, `packages/ui`, `packages/web`
- **PR:** [#2354](https://github.com/Prism-Shadow/penguin-harness/pull/2354)

[中文版](2026-12-30-session-docks.zh.md)

Drag the right dock past half the window when the conversation has room. The bottom dock now spans the conversation and the right dock, so the terminal can use the full width below both.

Use the move button to send the right dock to the bottom, or drag just one tab. An app moved beside an existing terminal stays visible when you switch between their tabs.

When a conversation loses its remote connection, App Center and local apps stay usable. The retry notice stays on the affected Session tools.

In a narrow right dock, the controls wrap below the tabs and the Models search box fits the available width.
