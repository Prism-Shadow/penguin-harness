# A long conversation opens as fast as a short one

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `trace`, `db`, `server`

[中文版](2026-12-23-long-history.zh.md)

Opening a conversation read its whole newest Trace file, although the page shows the last rounds only. For a file of 12 MB that was a second or more on a busy computer, at every visit. The server now remembers places in the file it can start from, and reads only the end.

## Details

- Reading the last rounds of a 12 MB file takes 3 ms of work instead of 67. The older rounds are read the same way, a piece at a time, as the reader scrolls up.
- The places lie 256 KiB apart and are kept in the new column `marks` of the table `trace_files`, which an existing `web.db` gets on the next start. They are derived from the Trace files and are made again when a file no longer fits them.
- The first time a long conversation is opened after the update, its file is read whole once more.
- Reading a long file lets other requests in between as soon as it has taken 16 ms, whatever the file's size, so a slow disk no longer holds up the whole server.
