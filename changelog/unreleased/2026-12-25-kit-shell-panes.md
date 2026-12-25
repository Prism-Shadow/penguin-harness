# The app window's two surfaces come from the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`

[中文版](2026-12-25-kit-shell-panes.zh.md)

`AppShell` takes `variant="panes"`: the sidebar and the page side by side as two surfaces, with a line between them and one under the top row, drawn by the new `AppShellSurface`. Collapsing the sidebar turns the whole window into the page's surface. The app uses it and looks as before.
