# Reduce work when opening a chat or reopening the desktop app

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `desktop`, `web`, `server`, `hmr`, `plugin`
- **PR:** [#2567](https://github.com/Prism-Shadow/penguin-harness/pull/2567)

[中文版](2026-12-27-desktop-web-startup.zh.md)

The desktop app checked for a running instance before loading the full shell. Fast starts skipped the extra progress window. The Web App deferred sidebar badge requests while the chat opened.

## Details

- Added the optional `--start-in-tray` flag on Windows. The server continued to run scheduled tasks while the window was hidden.
- Skipped compression for direct local asset requests that accepted uncompressed responses. The server reused concurrent compression work for other clients and logged each HTTP request once.
- Batched plugin interface checks and reused package declarations when listing plugin requests.
- Moved web archive decompression off the server's main thread and skipped unpacked dependencies when saving rollback copies.
- Added `PENGUIN_STARTUP_METRICS=1` to log elapsed time, CPU time and server process memory at startup step boundaries.
