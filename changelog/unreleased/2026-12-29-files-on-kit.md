# Files comes back as you left it, and its divider follows the pointer

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workspace`, `web`

[中文版](2026-12-29-files-on-kit.zh.md)

The Files panel is drawn with the component kit. Its open folders, its search, the place in the list and the open file are there at once when you come back to a conversation, and what changed on the disk meanwhile follows.

## Details

- The divider between the list and the open file follows the pointer for the whole drag, and the arrow keys move it. The list starts at about a third of the panel until you drag it.
- Making the panel narrower than its two columns keeps the open file, the place you are reading, and what you typed.
- The line you are reading stays at the top when the panel or the window changes its width.
- A file that was deleted says so. A picture or recording that an Agent made again is the new one once its turn ends.
- With words selected in a file, C copies the words and L its path. Rename starts with the name selected.
- At large text sizes the panel shows the list or the file, one at a time, until both have room. A file's buttons stay together on one line.
- Code that contains colors, such as `<b style="color:#d73a49">`, is shown letter by letter as it is.
- The panels of the last six conversations are remembered while the window is open. A text above 256 KB is read again.
