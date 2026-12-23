# A finished reply notifies once, and a click opens the right window

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`, `web`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[中文版](2026-12-23-notification-click.zh.md)

In the desktop app, clicking the notification of a finished reply now brings the window back and opens that chat, also when the window was closed into the menu bar or the system tray. Before, the click changed the chat out of sight and nothing appeared.

## Details

- With several windows open there is one notification, and none while a window of the app is in front. Before, every window made its own.
- The click brings forward the window that shows the chat. If none does, the main window opens it, and the other windows stay on their pages.
