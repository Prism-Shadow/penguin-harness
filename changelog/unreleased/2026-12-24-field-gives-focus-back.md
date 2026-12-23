# After a field in a page, the keyboard is back on its button

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`, `web`, `agent`, `organization`, `project`, `plugin`, `session`, `workspace`, `workbench`

[中文版](2026-12-24-field-gives-focus-back.zh.md)

Some fields open in the page itself and take the place of their button: the name of a new API key, a budget in Finance, a command rule, the find bar on a plugin's page. When you closed one, Tab started again at the top of the page. It now goes on from the button that opened the field.

## Details

- After renaming a file with the keyboard, the file's row under its new name has the focus.
- When you open **Search** in the sidebar with the mouse and close it with Escape, the space bar no longer opens it again. The same goes for popovers, such as the "…" at the top of the App Center, Models and Plugins.
- When you open the model picker, **Search**, **New workspace** or the folder of a chat with the mouse while you write a message, you can go on writing once it has closed.
- Letters typed while a window is open over the App Center no longer go into the search behind it.
