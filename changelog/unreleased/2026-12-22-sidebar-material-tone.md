# Frost's macOS sidebar lets more of the desktop through

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `ui`, `kit`, `web`

[中文版](2026-12-22-sidebar-material-tone.zh.md)

With the Frost theme on macOS, the sidebar shows more of the desktop behind the window than a native sidebar does, in light and dark mode. macOS lets the desktop through only while the window has the focus, and draws one flat grey behind the others.

## Details

- Frost's fill over the material is 45% opaque. Like the ink below, it is made from the pack's own colours, so a pack built on Frost keeps them over the material.
- While the material is on, secondary text is a step darker in light mode and a step lighter in dark mode, so it reads over any desktop. A theme pack sets that ink with the new `--ui-shell-fg-muted-vibrant` token.
- A folder's row pinned at the top of the conversation list no longer shows as a lighter band over the material.
- The opaque sidebar is unchanged: in a browser, on Windows and Linux, under "Reduce transparency", and in Primer, Console and Doodle.
