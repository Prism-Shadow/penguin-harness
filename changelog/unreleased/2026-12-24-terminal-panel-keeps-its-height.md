# The terminal panel no longer collapses when a shell comes on screen

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-24-terminal-panel-keeps-its-height.zh.md)

When the terminal panel opened, or you chose another shell in it, the panel shrank to nothing within a third of a second and then jumped back to its full height. It now fills its dock from the first frame on and stays there. The same holds for every set of tabs that fills a panel; tabs that are as tall as their content still glide to the new height.
