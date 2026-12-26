# The chosen category of the Plugins page stands clear in a narrow window

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-25-tabs-late-tab.zh.md)

In a narrow window, a row of tabs scrolls to the chosen one. When another tab arrived a moment later, as on the Plugins page while its categories load, the end of the chosen name could stay under the fade at the edge, or the tab could be pushed out of sight. The row now comes to rest at the same place whichever tab arrives last. A row that somebody has scrolled stays where it is.
