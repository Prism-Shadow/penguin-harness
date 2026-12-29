# Escape closes only what you are editing

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-24-escape-closes-the-editor-first.zh.md)

Pressing Escape while you edited a command rule closed the whole Project settings window. Now it closes that rule only, and asks first if you changed something in it. The next Escape closes the window.

## Details

- The same goes for a section or the block form of a ticket, and for the roll-back question in the version history. A ticket still asks before it drops your changes.
- If you opened the editor with the keyboard, the focus goes back to the button that opened it.
- Holding Escape down closes only the editor.
