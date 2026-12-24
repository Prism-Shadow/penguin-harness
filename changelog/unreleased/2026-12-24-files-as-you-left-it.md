# Files is as you left it when you come back

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workspace`, `library/session`

[中文版](2026-12-24-files-as-you-left-it.zh.md)

Coming back to a conversation, its Files panel first showed grey rows and an empty page, and had forgotten the search. The open folders, the place in the list and the search are now there at once, and the open file follows right after, at the place you were reading.

## Details

- What changed on the disk meanwhile follows quietly. A deleted file leaves the list, and if it was open, the panel says that it is gone.
- If reading again takes a moment, "Loading…" stands under the list.
- If the server can't be read at that moment, what was there stays, with a short note below it.
- The conversation doesn't wait for the open file.
- The panels of the last six conversations are remembered while the window is open. A text above 256 KB is read again.
- The page that lists the conversations for Files also keeps its search, its rows and its place, instead of starting again with "Loading…".
