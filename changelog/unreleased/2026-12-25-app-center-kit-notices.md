# The App Center uses the component kit's notices and form drafts

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `plugin`

[中文版](2026-12-25-app-center-kit-notices.zh.md)

The short notices of the App Center and the unsaved changes of its import and MCP dialogs now come straight from the component kit. The older library is no longer needed for either.

## Details

- Every short notice there stays for 5 seconds. Before, "Saved" went after 2.5 seconds and an error after 6.
