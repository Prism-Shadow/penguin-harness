# Settings and Storage use the component kit's notices

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `setting`, `storage`

[中文版](2026-12-25-settings-kit-notices.zh.md)

The short notices in Settings and Storage now come straight from the component kit, and the forms in Settings keep their unsaved changes with it. The older library is no longer needed for either.

## Details

- Every notice there stays for 5 seconds. Before, "Saved" went after 2.5 seconds and an error after 6.
- A failed request looks and stays as before, with its button for a report.
