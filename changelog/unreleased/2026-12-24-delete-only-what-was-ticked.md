# A chat used after you ticked it is never deleted

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `web`, `server`, `session`, `machine`, `docs`

[中文版](2026-12-24-delete-only-what-was-ticked.zh.md)

Clean up old chats, Manage chats and Archived chats delete a chat only if nothing happened to it after you ticked it. Before, reading the list again was enough to lose that: after another sort order, another number of days or a delete that broke off, a chat used in between was deleted for good. Now a tick keeps the time its row was read, and the list unticks a chat that has changed. A chat also stays when it was archived or taken out of the archive since, and when a message to it is still loading it. Writing to one of its subagents counts as using the chat, so it also moves up in the lists by last activity. In Archived chats the rows ticked one by one had no protection at all; they have the same one now, and a message says how many stayed.

Pressing Delete again while the first delete still runs no longer reports those chats as kept. Deleting many archived chats, here or on a connected machine, is waited for instead of being reported as failed after 20 or 30 seconds. When the connection breaks during a delete, the message says that some chats may be gone and that deleting may go on. If the server is too old to say when it read the list, nothing can be deleted there, and the page says why.
