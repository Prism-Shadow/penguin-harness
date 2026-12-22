# Archiving a chat says what still goes on in it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`, `setting`

[中文版](2026-12-23-archiving-stops-nothing.zh.md)

Archiving a chat never stops its work, and now it says so: “Archived, still running”, or “Archived, still waiting for your approval”, with Undo on the button and on ⌘Z. The archived chats carry the sidebar's marks for running, compacting, waiting and background work, live, and the page of an archived chat says when it needs your approval. If the server refuses, you are told; before, the chat simply stayed where it was. A menu's Copy says when it failed, too.

Deleting a workspace tells you first how many of its chats are running or waiting.
