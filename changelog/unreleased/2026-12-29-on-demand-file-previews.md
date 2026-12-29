# Install one preview from Files and cite a selection in chat

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workspace`, `library/plugin`, `library/workbench`, `library/session`, `packages/web`

[中文版](2026-12-29-on-demand-file-previews.zh.md)

Files offered matching previews from the configured plugin index. Installing a preview opened the selected file in place. New formats could be listed without rebuilding Web.

## Details

- The server fetched the selected release through its plugin installer and checked its integrity. Only the chosen workbench was enabled on the conversation’s Agent. Conflicting or disabled previews kept the original file available.
- A file page could add a selection to the chat draft without sending it. The reference chip showed the location, such as `#C3`.
- File pages received version changes from directory listings. They could compare the latest contents on request and save edits only against the version they had read.
