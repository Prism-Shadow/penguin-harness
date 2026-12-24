# What you type after a menu no longer presses anything

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`, `web`, `session`, `workbench`, `auth`

[中文版](2026-12-23-typing-presses-nothing.zh.md)

After opening a "…" menu with the mouse and closing it, or a window opened from it, the next Space opened the menu again and the next letter ran one of its entries: typing " a" could archive a conversation. Now the button takes the keyboard from no text field, so you go on writing in the message box, whichever way you close the menu. If no field had the keyboard, no control has it afterwards, and Tab goes on from the button. After a menu opened with the keyboard, the focus still returns to its button.

The same holds for every menu, such as List options and "+" in the message box, and for a window whose button was pressed with the mouse, such as New group in the App Center.

Words typed right after New chat or Rename in a "…" menu keep their first letter.

With the mouse, deleting or archiving a conversation or removing an app no longer moves the focus to the item beside it, where Space would have opened that one.
