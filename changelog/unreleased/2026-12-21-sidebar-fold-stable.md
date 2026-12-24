# Folding the sidebar no longer rearranges it mid-fold

- **Date:** 2026-12-21
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-21-sidebar-fold-stable.zh.md)

Folding the sidebar used to shrink the Project switcher and the account row to icon size and pull the Session list up the moment the fold began, while it was still on screen. It now keeps its layout until it is gone, so nothing inside the sidebar moves while the panel opens or closes.

## Details

- The kit's sidebar parts take their icon layout from a new `sidebar-icon` variant, and `data-sidebar-layout="expanded"` or `"icon"` pins a box's layout whatever the sidebar's state.
