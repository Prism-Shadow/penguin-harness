# Frost's dark danger badge clears WCAG AA on muted surfaces and overlays

- **Date:** 2026-12-31
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2612](https://github.com/Prism-Shadow/penguin-harness/pull/2612), [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[中文版](2026-12-31-danger-badge-contrast.zh.md)

In the dark mode of Frost, the default theme, the danger ink (`--ui-tone-danger-fg`) is a step lighter, `#f67c60` instead of `#f0765a`. A danger badge now reaches 4.55:1 on a muted surface, such as a workbench's `wb-card`, and 4.78:1 on an overlay, such as a menu; both were below the 4.5:1 that WCAG AA asks for.
