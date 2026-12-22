# A conversation's messages no longer wait behind the page's other requests

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`, `trace`, `core`

[中文版](2026-12-23-history-first.zh.md)

Opening a conversation asks the server for its messages and for some ten smaller things at the same moment. The messages took a few milliseconds of work, but the server set that work aside for every file it looked at and did something else in between, so on a busy computer they came after a second or more. The server now reads them in one go and starts on the rest of the page afterwards.

## Details

- `GET /api/sessions/:sessionId/history` and `/messages` look at the files of the conversation they are asked for and no longer check every other conversation of the Agent first. After a restart of the server this was a check of every Trace file there is.
- On the API socket, a call that asks for an event stream starts ahead of the other calls that arrived with it. Those start in the order they were sent, each in a turn of its own.
- Trace files up to 16 MiB are read at once. Reads that follow each other let other requests in after every 4 MiB.
- A Trace file that was copied by hand into the directory of another day than the conversation's own appears once the conversation list has been read. So does one behind a gap in the numbers, such as number 4 where 3 is missing.
