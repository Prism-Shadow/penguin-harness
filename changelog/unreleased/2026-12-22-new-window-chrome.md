# A second window of the desktop app looks and behaves like the first

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-22-new-window-chrome.zh.md)

A window opened with New Window now has the main window's top row in place of the system title bar, and on macOS its translucent sidebar. Before, two windows of the app looked different.

## Details

- Choosing "follow the system" in a second window now works when the main window is closed. The app used to stay in its last mode, because only the main window could report the choice.
- A second window never leaves the app's own pages: a link to a Workspace preview opens in the browser, as it does from the main window.
- A second window that cannot reach the server says so and has a Retry button.
