# The sidebar's search covers every conversation

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-22-sidebar-list-search.zh.md)

**Search chats** in the sidebar now searches the titles of all conversations, on this server and on connected machines. It used to look only at the ones already loaded, so it could miss most matches.

## Details

- Loaded matches show at once, and the rest join as each server answers.
- "No matching chats" shows only after every server has answered.
- If this server or a machine does not answer, the list says which one.
