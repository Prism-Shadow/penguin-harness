# Sidebar menus close when the page changes

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `kit`

[中文版](2026-12-24-sidebar-menus-close.zh.md)

If you opened a menu in the sidebar and then went back, the menu stayed over the page you came to. The next letter you typed ran one of its entries: "a" archived a chat. Now the menu closes when the page changes, and what you type goes to the new page.

## Details

- This holds for the menus of chats and folders, the Project menu, and the lists and tooltips there.
- A dialog opened from the sidebar, such as Delete chat or New workspace, closes too, and nothing is deleted or added. If you have typed a new name, you are still asked before it is dropped.
