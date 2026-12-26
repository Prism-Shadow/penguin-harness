# Folding the file tree from the keyboard keeps the focus in the panel

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`

[中文版](2026-12-22-files-divider-keyboard.zh.md)

Pressing Home, Enter or the left arrow on the divider in the Files panel can fold the file tree away. The focus now moves to the file tree button, where Enter brings the tree back. It had been lost together with the divider.

## Details

- The divider still leaves the row together with the tree.
