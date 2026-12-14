# Built-in browser: the start page shows each site's own icon

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `browser`, `web`, `ui`, `docs`
- **PR:** [#2159](https://github.com/Prism-Shadow/penguin-harness/pull/2159)

[中文版](2026-12-11-browser-start-page-site-icons.zh.md)

The new-tab start page's shortcuts (Google, Bing, Baidu, GitHub, Stack Overflow, Wikipedia) now show each site's own icon instead of a generic glyph.

- The server reads the icon from the site itself: it tries the icons the site's home page declares (`<link rel="icon">`, `shortcut icon`, `apple-touch-icon`), then `/favicon.ico`, and takes only bytes that are an image. It asks only the start page's own sites, through the server's proxy settings, and never a third-party favicon service.
- New route `GET /api/builtin-browser/site-icons/:site` (admins) answers the image. Icons are kept under `<root>/builtin-browser/site-icons/` and refreshed once a week. A site that gave no icon is left alone for an hour. The page keeps an answer for a day.
- A site whose icon cannot be had shows the glyph of what it is for (search, code, Q&A, encyclopedia), as before.
- An icon sits on a white plate in every theme and mode, so a dark mark still reads on a dark panel. The plate is a new token in `@prismshadow/penguin-ui`, `--ui-icon-plate` (the `bg-icon-plate` utility), which every built-in theme sets to white.
