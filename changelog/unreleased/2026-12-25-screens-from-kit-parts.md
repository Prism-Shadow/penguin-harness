# Find, search, files and the browser panel are drawn with the component kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `library/workspace`, `library/terminal`, `browser-automation`, `library/session`

[中文版](2026-12-25-screens-from-kit-parts.zh.md)

The find bar, the command palette, the files panel, the folder chooser, the terminal, the browser panel, the downloads panel and the rescue screens now use the component kit's own parts where they had parts, sizes and colors made by hand.

## Details

- Floating panels (find, downloads, safe mode, "the agent is using the browser") have one look: the same corner, edge and shadow.
- Warning, success and error texts on a pale ground of their own hue share one ink each.
- Counts and dots on icons have one size and place.
- Questions before a deletion in the files panel and the browser's settings share one dialog.
- A video in the files panel plays in the kit's player: play, position, sound, speed and full screen, also with the keyboard.
- When a machine is offline, the line about the last attempt to reconnect stands in the middle, with its icon, above the buttons.
