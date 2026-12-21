# The content pane's shadow shows beside the sidebar

- **Date:** 2026-12-21
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-21-sheet-shadow-sidebar-edge.zh.md)

The content pane is a sheet with a soft shadow and edge, but along its left side the sidebar was painted over both, so that edge looked cut off. The sidebar no longer sits on a layer of its own in the app shell, so the sheet's edge and shadow show on all four sides, with the sidebar open or folded, in every theme pack.
