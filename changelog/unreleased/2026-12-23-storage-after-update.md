# Storage measures disk usage again after a hot update

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `storage`

[Chinese](2026-12-23-storage-after-update.zh.md)

After a hot update, Settings → Storage could open without ever showing disk usage. The old measurement now stops without cancelling the next one. You no longer need to restart the server to refresh the totals.
