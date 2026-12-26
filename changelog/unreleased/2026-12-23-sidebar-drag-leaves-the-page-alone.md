# Dragging the sidebar's edge takes a quarter less work

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-23-sidebar-drag-leaves-the-page-alone.zh.md)

Dragging the sidebar's edge takes about a quarter less work, so it follows the pointer more closely on a busy computer.

## Details

- `SidebarResizeHandle` writes `--sidebar-width` on the sidebar while it is dragged, and on `SidebarProvider` once it is let go. Each step had restyled more than 150 elements of the page around it.
- An element outside the sidebar that reads `--sidebar-width` gets the new width at the release, not during the drag. With `data-beside-sidebar` it gets it during the drag too.
- In a scripted drag beside a long conversation, the median frame that drew took 3.3 ms instead of 4.8 ms.
