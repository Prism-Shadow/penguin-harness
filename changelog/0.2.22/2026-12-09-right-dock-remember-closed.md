# A dock you put away stays away until you open it

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2100](https://github.com/Prism-Shadow/penguin-harness/pull/2100)

[中文版](2026-12-09-right-dock-remember-closed.zh.md)

Putting a conversation's dock away is now remembered. Before, a right dock closed while it showed a Session tool (Files, the terminal, Memory and the other tools opened from the dock) came back open the next time you switched back to that conversation, and again after a reload.

- **What counts as putting it away:** the toolbar's dock button, the dock's own ×, the keyboard command that shows or hides it, and Ctrl+` on the terminal it shows.
- **What no longer opens it:** switching back to the conversation, reloading the page, and a tool's definition finishing loading. The tool keeps its tab, so the next open shows it.
- **What still opens it:** the toolbar button, the keyboard command, the floating button's entries, the dock's "+" menu and start page, choosing a tool from Shortcuts or the App Center, choosing an app docked beside a conversation in the sidebar, and dragging a running app onto the conversation.
- **A tool closed while the dock is away** leaves the dock away. Before, closing or moving it could reopen the dock as it was before the tool came.

The put-away mark is stored with the conversation's arrangement in `penguin.dock.layout`; arrangements stored before this change read as not put away.
