# A page's search and buttons share one line in a wide panel

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `packages/kit`, `library/model`

[中文版](2026-12-23-page-header-one-line-in-a-panel.zh.md)

In a conversation's bottom panel, and in a window too narrow for the top row, a page's search field took the whole width of its actions and pushed the buttons onto a second line. The field is now about as wide there as on the top row and gives way before a button does, so the header takes one line less and more of the page is in view. Where they do not all fit, on Models for example, the search has a line of its own and every button stays in the header.
