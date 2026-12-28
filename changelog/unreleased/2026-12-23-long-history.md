# A long conversation opens quickly from the second visit on

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `trace`, `db`, `server`

[中文版](2026-12-23-long-history.zh.md)

Opening a conversation read its whole newest Trace file, although the page shows the last rounds only. With a file of 12 MB the messages took about three seconds on a busy computer, at every visit. The server now remembers places in the file it can start from. From the second visit on after a start of the server, it reads only the end, and the messages are there in 0.14 seconds.

## Details

- The first visit after each start still reads all files of the conversation whole, to see whether a task was left open. The newest file is read once then, no longer twice.
- The first time a conversation is opened after the update, its files are read once more, to find these places.
- From the second visit on, the last rounds of a 12 MB file take 6 ms of work instead of 98. The older rounds are read the same way, a piece at a time, as the reader scrolls up.
- One task of thousands of steps no longer costs more with every step. A file with 30,000 steps took about 15 seconds of work at every visit; now its first read takes about 2 seconds and each later one 50 ms.
- The places lie 256 KiB apart and are kept in the new column `marks` of the table `trace_files`, which an existing `web.db` gets on the next start or with a hot update, whichever comes first. They are derived from the Trace files.
- A Trace file that was edited, replaced or put back from a backup is noticed by its size and times. The kept places are then checked against its content, and those that no longer fit are made again. The totals kept for a conversation's earlier files follow the same rule; before, an edit that left the size as it was went unnoticed there.
- Other requests are answered while a long file is read for the page. With a task of 6,000 steps they waited for half a second of work, now for about 50 ms at most.
