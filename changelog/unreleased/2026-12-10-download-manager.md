# Downloads stream, resume and show their progress in one panel

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `web`, `ui`, `workspace`, `desktop`
- **PR:** [#2140](https://github.com/Prism-Shadow/penguin-harness/pull/2140)
- **Issue:** [#2106](https://github.com/Prism-Shadow/penguin-harness/issues/2106)

[中文版](2026-12-10-download-manager.zh.md)

A file download (`GET …/workspace-files/content?download=1`) now streams from disk instead of reading the whole file into memory, so the 50 MB limit is gone for downloads; the inline preview keeps it. The answer carries `Accept-Ranges: bytes`, a weak `ETag` and `Content-Length`. A single `Range` answers `206` with `Content-Range`, a range past the end answers `416` with the error code `range_not_satisfiable`, and any other `Range` gets the whole file. Byte-addressed answers are never compressed, so a `.json` download keeps its length and its ranges. The same holds through the machine proxy.

Every download in the Web App goes through one downloader: the Files panel's menu and preview, the read-only file browser, Trace exports, and the workbench, Skill, hook, memory, theme and Agent archive exports. At most three run at once and the rest wait. A download panel lists each one with its progress, speed and time left, and offers Cancel, Retry, Open, Show in folder (desktop app) and Remove, plus Clear finished. A refused download stays in the list with the server's status and reason instead of a toast. In Chromium browsers the file is written to disk as it arrives through the save dialog, and a dropped download resumes by `Range` when the file has not changed (same `ETag`), otherwise it starts over. Other browsers save it when it completes. The panel docks on the window's right edge, beside every page and the conversation's own docks, with a width you can drag and that is kept; below 1024px it docks at the bottom of the page instead, as a band at most about two rows tall whose list scrolls, so the conversation above keeps its room. It stays open as you navigate and across a reload until you close it; closing it stops no download, and the next download opens it again, bringing the new row into view without taking the keyboard focus. The browser's list is kept in `localStorage` (`penguin.downloads`); a download that was moving when the page reloaded comes back as interrupted, ready to retry. Whether the panel is open is kept too (`penguin.downloads.panel`), and its width (`penguin.downloads.width`). Signing out empties the list and removes the stored copy and the panel's state.

In the desktop app, downloads are handed to the main process: they stream to the Downloads folder (with ` (1)`, ` (2)` … when the name is taken), and the panel can open the file or show it in the file manager. A download link the app did not start (in a workbench or a preview window) lands there too and appears in the panel.
