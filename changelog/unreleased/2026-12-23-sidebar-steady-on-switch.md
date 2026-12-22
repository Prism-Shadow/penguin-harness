# The page no longer slides when you switch to a conversation with its side panel open

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-sidebar-steady-on-switch.zh.md)

In a narrower window the sidebar folds to its icons to make room for a conversation's side panel. Switching between a conversation with the panel open and one without used to play that fold over the page you were opening, so its text slid sideways or waited beside the icons for a moment. Now everything is in its place as soon as the page appears.

## Details

- This also holds for Agents, Settings and the other pages without a side panel, and when you switch several times in a row.
- The page you are leaving, and an app docked in its side panel, stay where they were while they fade out.
- The fold button, and opening or closing the panel yourself, still move the sidebar smoothly.
- If you had folded the sidebar yourself, one press on the fold button brings it back beside an open panel. It took two.
