# "Open in a new window" opens the chat in the desktop app

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`

[中文版](2026-12-22-chat-in-a-new-window.zh.md)

**Open in a new window** in a chat's right-click menu now opens the chat in a window of its own in the desktop app. Before, nothing happened, because the app refused to open its own pages in a window.

## Details

- Choosing it again for the same chat brings its window forward.
- A new chat and the sidebar's pages (Agents, App Center, Machines, Plugins) can open in a window of their own as well.
- Only these addresses open such a window, and only when a window of the app asks for it. A page shown in a preview window cannot, and links to other sites still open in the browser.
