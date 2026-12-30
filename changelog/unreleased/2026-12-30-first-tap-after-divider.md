# The first tap after dragging a divider counts

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-30-first-tap-after-divider.zh.md)

Someone who dragged a panel's edge with a quick finger and then tapped a button, such as Full screen, could find that the tap did nothing. In Chrome on Android, Windows and Linux the first tap after such a drag was lost. It now counts, for the panel beside a conversation, the sidebar and floating panels.
