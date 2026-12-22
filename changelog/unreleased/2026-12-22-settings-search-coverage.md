# Settings search finds what is on every page, plugins included

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `web-plugin`, `plugins`

[中文版](2026-12-22-settings-search-coverage.zh.md)

Many settings could not be found: the user name, upload and terminal limits, the notification permission, the cleanups, plugin pages and their options. Some results opened a page without going to the row.

## Details

- Every installed plugin with a page is found by its name in both languages, and administrators also find each of its options. The result says which plugin it is on.
- Backups, the storage cleanups, the browser's settings and the separate limits have results of their own that go to the row. A result inside a closed Advanced section opens the section.
- Results that led to the same place under two names are gone.
- On a phone, the list of settings has its title and the search field, and its rows are large enough to tap.
- A plugin's web half can name what its Settings page holds (`SettingsSectionCode.search`).
