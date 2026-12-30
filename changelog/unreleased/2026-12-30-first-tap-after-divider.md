# The first tap after dragging with a finger counts

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `kit`, `web`, `setting`

[中文版](2026-12-30-first-tap-after-divider.zh.md)

Someone who dragged a panel's edge with a quick finger and then tapped a button, such as Full screen, could find that the tap did nothing. In Chrome on Android, Windows and Linux the first tap after such a drag was lost. It now counts, also after dragging the sidebar's edge, a floating panel, the round tools button, a slider, a colour, a picture to crop or a row of a plugin's table.
