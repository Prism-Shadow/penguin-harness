# A menu opened in a dock that just slid in stays open

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[中文版](2027-01-01-dock-first-right-click.zh.md)

Bringing the current tab into view while the dock slid in also pushed the dock's content sideways: it slid in up to 11 pixels off and came to rest 1 pixel off. When that last pixel snapped back under an open menu, the menu closed, so a right-click on a file could open nothing. The dock no longer scrolls its own content.
