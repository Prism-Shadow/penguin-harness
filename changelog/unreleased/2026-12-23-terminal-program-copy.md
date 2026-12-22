# A copy made by a program in the terminal reaches the clipboard

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/terminal`

[中文版](2026-12-23-terminal-program-copy.zh.md)

When a program in the terminal copied something (tmux's copy mode, vim, or a tool on a remote machine), the clipboard was emptied: the text was lost, and so was what you had copied before. The text now arrives. A copy that cannot be read leaves the clipboard as it was.

When a program asks for the content of the clipboard, the app now refuses without reading it. Before, the app did read it, but the answer failed and never reached the program.
