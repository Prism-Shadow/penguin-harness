# Network settings no longer jump while the providers load

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `setting`

[中文版](2026-12-23-network-settings-stand-still.zh.md)

On a slow connection, the upload and resource limits in Settings › Network moved down when the providers of the reachability test appeared. The test is now the last card on the page, so nothing moves.

## Details

- The row with the Test button is called "All providers" and says that it checks the saved settings.
