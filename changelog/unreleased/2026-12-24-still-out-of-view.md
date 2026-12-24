# Lists out of view no longer cost the page when a conversation comes in

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-24-still-out-of-view.zh.md)

When a conversation came into the sidebar or left it, the page also measured the rows of folders nobody could see, and animated every folder further down to its new place. Rows in a folder out of view are now not measured, and folders that stay well outside the view take their new places at once. What is on screen, comes onto it or leaves it moves as before.
