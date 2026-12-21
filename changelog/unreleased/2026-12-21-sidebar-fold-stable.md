# Folding the sidebar no longer rearranges it mid-fold

- **Date:** 2026-12-21
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-21-sidebar-fold-stable.zh.md)

Folding the sidebar to its rail used to shrink the Project switcher and the account row to icon size and pull the Session list up the moment the fold began, while the column was still on screen; unfolding grew the rail's avatar as it faded. Each one now keeps its own layout until it is gone, so nothing inside the sidebar moves while the panel opens or closes.

## Details

- In a browser, the fold control stays in the same place in the column and on the rail.
- The kit's sidebar parts take their icon layout from a new `sidebar-icon` variant, and `data-sidebar-layout="expanded"` or `"icon"` pins a box's layout whatever the sidebar's state.
