# Backup & move: each row says where its backup stands

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `plugins`, `web`
- **PR:** [#2269](https://github.com/Prism-Shadow/penguin-harness/pull/2269)

[中文版](2026-12-16-backup-feedback.zh.md)

Back up on Settings › Server › Backup & move now shows its result on its own row. While the server writes the file, the row says Packing… and how much has arrived, and its Back up button is disabled. Once the file is saved, the row says "Backed up as <file> (<size>)", with Show in folder in the desktop app. If the backup fails, the row gives the reason and a Retry link.

## Details

- Back up goes through the app's own downloader, as every zip export does, so the backup is also listed in the download panel. The row reads that same download. It is not a second notification, and no toast is shown.
- The row reports success only once the file exists: in a browser, when the last byte is written and saved; in the desktop app, when the shell reports the download complete.
- Where the browser has a save dialog, it opens first. Dismissing it starts nothing.
- The row keeps its line while the page is open, including after Settings is closed and opened again. Cancelling or removing the download in the panel clears the line.
- The plugin web face gains `startDownload`, which resolves to the download's id (or null when the save dialog is dismissed), the `useDownload(id)` hook, `retryDownload` and `revealDownload`.
