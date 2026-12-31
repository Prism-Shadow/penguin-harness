# Frost's dark danger badge clears WCAG AA on muted surfaces and overlays

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2612](https://github.com/Prism-Shadow/penguin-harness/pull/2612), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[中文版](2026-12-31-danger-badge-contrast.zh.md)

In the dark mode of Frost, the default theme, the danger ink (`--ui-tone-danger-fg`) was lightened from `#f0765a` to `#f67c60` in the same hue. On its own tint it went from 4.25:1 to 4.55:1 over a muted surface, such as a workbench's `wb-card`, and from 4.47:1 to 4.78:1 over an overlay, such as a menu. WCAG AA asks for 4.5:1. The theme contrast test now measures every tone's ink on its tint over the page, card, muted, inset and overlay surfaces, in every theme and both modes.
