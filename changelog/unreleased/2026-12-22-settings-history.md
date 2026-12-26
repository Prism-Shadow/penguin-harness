# Going back in Settings returns to where you were, and Back to app survives a reload

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-settings-history.zh.md)

Going back to a Settings page opened it at the top again. After a reload, "Back to app" went to the home page instead of the page Settings was opened from.

## Details

- Back and forward return each page to where it was scrolled, also when its rows load late. A page opened anew starts at its top, and a link to one setting still scrolls to it.
- A link to one setting puts the keyboard on that setting's control, also for the upload, terminal and browser limits, whose fields load a moment later.
- "Back to app" and Esc remember the page Settings was opened from for as long as the window is open, reloads included.
