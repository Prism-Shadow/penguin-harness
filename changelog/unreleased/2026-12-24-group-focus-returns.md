# Closing an app from an App Center group takes you back to its card

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `packages/web`, `library/workbench`

[中文版](2026-12-24-group-focus-returns.zh.md)

After you closed Models or Cost Center, opened from a group in App Center, or left it with Back, the group was open again but the keyboard was on its first app, so the next Enter opened the wrong one. It is now on the app you came from. With another app open as well, closing one could show that other app instead of the group. An app you close now goes back to the page you opened it from, if that page is still open.
