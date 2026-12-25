# A dock in the app window takes its line, surface and row from the kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `session`, `web`

[中文版](2026-12-25-kit-dock-top-row.zh.md)

A right `Dock` takes `topRow`: its header is then the end of the window's top row, and its line starts under it. In an `AppShell variant="panes"` a dock stands on the page's surface, with the shell's line. The app's docks use both and look as before.

The row beside a right dock reads what the dock does from a mark on the row, no longer from a `:has()` that went through the whole conversation at every word of a reply.
