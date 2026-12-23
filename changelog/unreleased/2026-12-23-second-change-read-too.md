# The second of two quick changes to a list is read as well

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-second-change-read-too.zh.md)

A list that changed again while the page was still reading it after the first change kept showing the first one, for example an Agent's plugins on the Plugins page. The page now reads it once more. A page that was kept hidden also reads its lists again when it is shown, if they are more than two seconds old.
