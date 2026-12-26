# The macOS menu bar has the app's commands, in the app's language

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `desktop`, `web`
- **PR:** [#2359](https://github.com/Prism-Shadow/penguin-harness/pull/2359)

[中文版](2026-12-22-mac-menu-bar.zh.md)

On macOS the menu bar now has Settings… (⌘,), New Chat (⌘N), New Window (⇧⌘N), Close Window (⌘W), Find, Search, the command palette, and entries for the sidebar, the side panels and the terminal. It is in the app's language and changes with it. Before, it had the system's standard entries only, always in English, and ⌘W did nothing.

## Details

- An entry runs the same command as its shortcut, and shows the key set under Settings › Keyboard shortcuts. A changed key changes in the menu at once.
- An entry acts on the window in front. With no window open, New Chat, Settings, Search and the command palette open the main window for it; the entries that need a window are greyed. So is an entry that would do nothing on the page in front, such as Find where there is nothing to search, or anything behind an open dialog.
- ⌘W closes the window like its red button, or a panel's tab ([details](2026-12-23-close-tab.md)). ⌘= zooms in, as ⌘+ does.
- Reload, Force Reload and Developer Tools are in the Developer submenu of View, with the same keys.
- On Windows and Linux the menu, which F10 brings up, is unchanged.
