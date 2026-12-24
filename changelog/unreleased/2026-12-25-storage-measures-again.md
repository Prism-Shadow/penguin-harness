# Storage sizes are measured again after a plugin was added or removed

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `storage`

[中文版](2026-12-25-storage-measures-again.zh.md)

After a plugin with a server part was turned on or off, the Storage page showed no new sizes until the server started again.

## Details

- The sizes, the cleanup's amounts and the count of old chats now arrive as before.
- A row that can't say how much it frees now says so in words, and no row changes its height when the amounts arrive.
