# An Agent's edit of a page no longer takes your unsaved words

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `workbench`, `kit`

[中文版](2026-12-25-app-page-new-version.zh.md)

When an Agent changes a page while you have unsaved words in it, the page no longer reloads and loses them. It stays as it is, and a line below it says "This page has a new version" with a Reload button.

## Details

- Reload asks before it discards the words.
- Once everything is saved, the page takes the new version by itself. A page without unsaved words does so at once, as before.
- The kit's `AlertBanner` takes `side="bottom"`.
