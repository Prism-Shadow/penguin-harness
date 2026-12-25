# The app asks before it ends an app's page with unsaved edits

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `workbench`, `kit`

[中文版](2026-12-25-app-page-unsaved.zh.md)

An app an Agent has built can hold a form that isn't saved yet. Closing that app, reloading it, switching to another Project, closing the window or quitting now asks first, in PenguinHarness's own words. "Discard changes" always goes on. Going to another page asks nothing, because the app keeps running.

## Details

- A page that draws with `@prismshadow/penguin-kit` says it by itself, through `useFormDraft` or `useUnsavedChanges`.
- Any other page can post `{ type: "penguin:unsaved", unsaved: true }` to the window around it, and `false` once everything is saved. A page that says nothing ends at once, as before.
