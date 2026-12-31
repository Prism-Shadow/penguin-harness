# A conversation's messages no longer wait behind the page's other requests

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`, `trace`, `core`
- **PR:** [#2398](https://github.com/Prism-Shadow/penguin-harness/pull/2398)

[中文版](2026-12-23-history-first.zh.md)

Opening a conversation asks the server for its messages and for some ten smaller things at the same moment. The messages took a few milliseconds of work, but the server set that work aside for every file it looked at and did something else in between, so on a busy computer they came late. The server now reads them first and starts on the rest of the page afterwards.

## Details

- `GET /api/sessions/:sessionId/history` and `/messages` looked only at the files of the conversation they were asked for and no longer checked every other conversation of the Agent first. After a restart of the server this had been a check of every Trace file there is.
- On the API socket, a plain read (`GET`) started behind the event streams and writes that arrived with it. The reads started in the order they were sent, each in a turn of the event loop of its own.
- A Trace file was read a piece at a time, with at most about 16 ms of reading in one turn of the event loop, so that a long file did not hold up other requests. Several conversations read at once took turns.
- A task of thousands of steps no longer cost more with every step: its tool time was carried along instead of being summed again at each one. The totals kept for a conversation's earlier files were made again once.
- When a task ran on from one Trace file into the next, the first read of these files could count tools that ran later than the start of the page into the tool time before it. It counted only the earlier ones, as every later read did.
- A Trace file that was copied by hand into the directory of another day than the conversation's own appeared once the conversation list had been read. So did one behind a gap in the numbers, such as number 4 where 3 is missing.
