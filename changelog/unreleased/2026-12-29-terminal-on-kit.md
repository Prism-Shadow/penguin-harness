# The terminal follows the panel and the theme, and has a menu of its own

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/terminal`

[中文版](2026-12-29-terminal-on-kit.zh.md)

The terminal's panel and page are drawn with the component kit, and the screen keeps up with what happens around it.

## Details

- Lines wrap at the panel's edge while the edge is dragged. They had stayed as they were until the hand rested. The shell is told of the new size once, when the panel rests; full-screen programs such as `less` or `vim` are told during the drag. On touch devices the terminal refits when the panel rests, as before.
- When you change between light and dark, or to another theme, a terminal on screen changes with the page. A dark terminal in a light app, and the other way round, stays as set.
- A right-click opens a menu: open or copy the link under the pointer, Copy, Paste, Select all. On Windows it copies the selection or pastes, as Windows' own terminals do. The menu of a tab starts another terminal, copies its folder or closes it.
- A copy made by a program in the terminal, such as tmux's copy mode or Neovim over a remote connection, reaches the clipboard. A program can't read the clipboard.
- Chinese, Japanese and Korean characters fill their two cells, so a line reads without gaps.
