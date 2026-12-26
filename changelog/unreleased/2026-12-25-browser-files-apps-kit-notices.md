# The browser, Files and App Center use the component kit's notices and form drafts

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `browser-automation`, `workspace`, `workbench`

[中文版](2026-12-25-browser-files-apps-kit-notices.zh.md)

The short notices of the browser panel and the Files panel now come straight from the component kit. So do the unsaved changes in the homepage dialog and in App Center's two folder dialogs. The older library is no longer needed for either.

## Details

- Every such notice stays for 5 seconds. Before, "Saved" went after 2.5 seconds, a piece of news after 4, a warning or an error after 6.
- A failed request looks and stays as before, with its button for a report.
