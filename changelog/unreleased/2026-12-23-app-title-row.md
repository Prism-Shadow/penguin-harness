# The title and buttons of AI Slides, Image Studio and Support stand on the window's top row

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `library/workbench`, `plugins`

[中文版](2026-12-23-app-title-row.zh.md)

These three apps drew their title under the window's top row, which stayed empty. Their title, way back, menus and buttons are now on that row, like every other page's, and go with it when the sidebar folds.

## Details

- The app draws the row with its own buttons and menus. What does not fit goes into the "…" menu, and the focus comes back to the button after a dialog it opened.
- In a dock, on a phone and as a full page the three apps show their own header.
- Any other app keeps its own header. An app's author can ask for the row with `"titleRow": true` in the tab's `renderer.iframe` and the message `penguin:title-row`; the `penguin-plugin` Skill describes both.
- While an app is still being looked up, the row no longer says "App Center" first.
- A tool page that cannot be opened says so on the row too, which was empty.
- AI Slides and Support are called the same on their own page as in the sidebar and App Center. An installed copy takes the new name and the row with its next update.
