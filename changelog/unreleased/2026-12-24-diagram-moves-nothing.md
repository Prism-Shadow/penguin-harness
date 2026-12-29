# Opening a chat with a diagram no longer moves the page

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2482](https://github.com/Prism-Shadow/penguin-harness/pull/2482)

[中文版](2026-12-24-diagram-moves-nothing.zh.md)

While a chat with a Mermaid diagram opened, a scrollbar could flash at the edge of the window, and everything on the right moved to the left and back. The page now stays where it is while the diagram is drawn.
