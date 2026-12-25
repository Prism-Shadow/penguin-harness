# The chosen tab stays in view as the tabs around it change

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-25-tabs-after-choice.zh.md)

In a narrow window, a row of tabs glides to the tab you choose. When another tab then got a longer name or arrived before it, the chosen one could slide under the fade at the edge or out of sight. The row now follows, but only as far as the chosen tab needs. A row that you have scrolled stays where it is.
