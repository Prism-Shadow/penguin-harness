# Hiding an app and undoing it at once keeps the app shown

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `workbench`

[中文版](2026-12-25-app-switches-in-order.zh.md)

Two changes to an Agent's workbenches made right after each other could be written the wrong way round when the disk was slow: an app that was hidden and brought back with Undo stayed hidden. They are now written in the order they were made. This holds for showing and hiding in the App Center and the sidebar, switching workbenches on and off, going back to a version, and deleting.
