# A copy made by a program in the terminal reaches the clipboard

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/terminal`

[中文版](2026-12-23-terminal-program-copy.zh.md)

When a program in the terminal copied something, the text never reached the clipboard. That affected tmux's copy mode and Neovim over a remote connection, for example. Neovim's copies also emptied the clipboard, so what you had copied before was lost. The text now arrives, and a copy that cannot be read leaves the clipboard as it was.

When a program asks for the content of the clipboard, the app now refuses without reading it. Before, the app did read it, but the answer failed and never reached the program.
