# The Agent's pages use the component kit's notices, form drafts and copy button

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `agent`

[中文版](2026-12-25-agent-page-kit-notices.zh.md)

The short notices on the Agent's pages, the unsaved changes of their forms and the "Copy prompt" button of the import dialogs now come straight from the component kit. The older library is no longer needed for them.

## Details

- Every short notice there stays for 5 seconds. Before, "Saved" went after 2.5 seconds and an error after 6.
- A failed request looks and stays as before, with its button for a report.
