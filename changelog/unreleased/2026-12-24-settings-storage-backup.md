# Storage and backup read as one page

- **Date:** 2026-12-24
- **Type:** feat
- **Scope:** `plugins`, `web`, `server`, `docs`

[中文版](2026-12-24-settings-storage-backup.zh.md)

- Settings › Storage & backup starts with one bar of what takes the space, a colour for each kind. Under it, **Free up space** lists the ways to make room. Caches and temporary files, and chats idle for 30 days, say how much they can give back; the archived chats are one press away. The page is there at once, and the amounts fill in without moving anything.
- A backup holds the parts you tick: Projects, the plugin list, Agents, conversations, or all of them in one file. The card says what no backup holds: accounts, keys, messaging bots, usage history, files attached to conversations and the files in Workspaces.
- **Restore from a file…** takes any backup, older ones included. When the file holds more than one part, you can leave parts out. The card then says how many Projects and Agents were restored or replaced, without counting the kinds there were none of.
- To import a conversation you choose the file first, and are then asked which Project and Agent it goes to.
- For scripts: `GET /api/admin/backup/<parts>` takes several parts separated by commas, and `GET /api/me/storage/freeable` says what can be freed.
