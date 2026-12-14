# A nicer default app icon

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `ui`
- **PR:** [#2131](https://github.com/Prism-Shadow/penguin-harness/pull/2131)

[中文版](2026-12-10-default-app-icon.zh.md)

An app that brings no artwork of its own wears a new default icon. This covers a third party's workbench, a workbench an Agent wrote, and a plugin app whose icon is not a monochrome SVG. The icon is now an app's window: a blue frame with three dots on its title bar, and on its white pane a pale sidebar, a yellow card and a line of text. Before, it was the blank icon's template, a grey square with a guide circle and corner lines. The App Center tile, the sidebar's round mark, and the bare glyph in the "+" menu, the floating ball and the dock all draw the new window. In code, the line glyph `ICONS.appTemplate` is now `ICONS.appLayout` in every icon set.
