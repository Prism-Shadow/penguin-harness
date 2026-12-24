# A smaller stylesheet for the component kit

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `kit`

[中文版](2026-12-24-smaller-kit-stylesheet.zh.md)

The kit's stylesheet is about 1.7 KB smaller after compression, and its components look as before. The speeds of one spring share a single curve, written with fewer stops.

A class or a variable given to a `DrawerContent` now wins over the drawer's own. `[--drawer-content-width:50%]` on a side drawer used to have no effect.
