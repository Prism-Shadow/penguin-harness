# The Models page uses the component kit's notices

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `model`

[中文版](2026-12-25-models-kit-notices.zh.md)

The short notices of the Models page now come straight from the component kit, and its forms keep their unsaved changes with it. The older library is no longer needed for either.

## Details

- Every notice there stays for 5 seconds. Before, "Saved" went after 2.5 seconds, "Already up to date" after 4 and an error after 6.
- A failed request looks and stays as before, with its button for a report.
