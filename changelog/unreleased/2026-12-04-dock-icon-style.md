# The conversation's right dock draws its own icons in one ink

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `web`, `ui`, `browser`, `terminal`
- **PR:** [#2048](https://github.com/Prism-Shadow/penguin-harness/pull/2048)

[中文版](2026-12-04-dock-icon-style.zh.md)

The dock's start page draws every tile as its "+" menu glyph on the neutral tile. Before, Terminal, Files and Browser wore their coloured App Center art among six grey glyph tiles. The App Center keeps each app's own icon, and the Terminal and Browser tiles there are unchanged.

In the Browser panel's tab strip, a tab with no favicon shows its globe in the tab's own ink rather than the link colour. A website's favicon keeps its colours. The terminal panel's shell tabs draw their mark in the tab's ink too, so the two panels' strips and the dock's own tab strip match.

The gallery's launch tiles board shows the start page the same way.
