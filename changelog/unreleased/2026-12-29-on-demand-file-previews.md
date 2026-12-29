# Install one preview from Files

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `library/workspace`, `packages/web`

[中文版](2026-12-29-on-demand-file-previews.zh.md)

Files gained an install button for available previews. It showed the download size before fetching a single workbench for the conversation’s Agent. After installation, the selected file opened in the preview pane. Later selections used the installed copy.

## Details

- The Web build accepted a local list of pinned archives through `PENGUIN_FILE_PREVIEWS`. Builds without the list kept the existing preview and manual import paths.
- Files checked the archive’s integrity and size before importing it. It skipped offers for disabled or conflicting handlers and kept the original file available when a download failed.
