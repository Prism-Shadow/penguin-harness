# Dialogs are one calm surface

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `web`, `plugins`

[中文版](2026-12-24-one-surface-dialogs.zh.md)

Dialogs lost the tinted band and the line under their text. Title, text and buttons now stand on one surface with more room around them, and three buttons such as "Cancel", "Switch anyway" and "Compact, then switch" fit on one line.

## Details

- "Cancel" and other secondary buttons in a dialog are a soft fill without a border.
- A long dialog still keeps its title and buttons in view. A thin line above the buttons shows while there is more to read, and only then. Buttons that don't fit on one line are stacked, the main one on top.
- Side panels and the plugin download panel follow the same look. In the download panel each package starts with its own name, followed by its publisher in quieter text; a name that doesn't fit ends in an ellipsis and shows whole when you point at it.
