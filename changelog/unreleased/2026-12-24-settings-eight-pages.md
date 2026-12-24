# Settings has eight pages

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `web`, `web-plugin`, `library/setting`

[中文版](2026-12-24-settings-eight-pages.zh.md)

- Settings has eight pages instead of fourteen: Appearance, Chat & notifications, Keyboard, Account & users, Agent access, Storage & backup, Server and General & updates. The Server page is an administrator's.
- Links, bookmarks and the browser's history that name an old page open the page that has the setting now. The Settings search still knows the old pages' names, and says where their settings are.
- Some settings moved to the screen they belong to: the currency to the Cost Center, plugin sources and module requests to Plugins, resource collection to the Task Manager. A plugin’s options open from its card on Plugins.
- Searching for "permission" finds Agent access first. A result opened from an empty chat now gets the keyboard focus.
- A page of a plugin that names no Settings page has a row on General & updates. `SettingsSectionData.category` takes the names of the eight pages; the old names still work.
- The table of old and new addresses is `packages/web/src/lib/settings-map.ts`. Each page has a folder in `library/setting/src/web/pages`.
- The way back over a page inside another is easier to hit: a breadcrumb's link is 24 px tall.
