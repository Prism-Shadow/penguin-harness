# In a low window the message box and the bottom panel hold still

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-low-window-steady.zh.md)

In a window narrower than 1024 px, the bottom panel's edge could jump up and down without end while the window was low, and the message box could be cut to less than one line. How tall the two were also depended on how the window had been resized. Now each window size has one arrangement, and it is there in the first frame.

## Details

- The message box gives way only when it no longer fits above the panel. A one-line box stays whole.
- The text field keeps the same greatest height in a low window as in a tall one. Before, it could grow past it.
- When the window changes how much room the message box has, the panel follows at once, without its opening motion.
