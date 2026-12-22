# Queued messages outlive the server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `platform`, `db`, `server`

[中文版](2026-12-22-queued-messages-kept.zh.md)

A message sent while the agent works is on disk before it shows as queued. When the server stops first, quitting the desktop app included, the message returns to the composer the next time the conversation is opened. Before, it was gone.

## Details

- The queues for steering and follow-ups were kept in memory only. Each message a person queues now has a row in the new `queued_messages` table, until a run has recorded it or it is recalled.
- After a restart nothing is sent by itself: the run the messages waited for is over. All of them come back at once, in the order they were sent, with images, audio clips and files.
- A message that a run was given just before the stop is looked up in the Trace. It comes back only when the Trace does not hold it, so it is never sent twice.
- Several messages that come back at once now keep their order in the composer. They used to be reversed.
- Inputs the server queues for itself, such as a schedule's, are not kept. `penguin` in the terminal does not show returned messages; they wait for the Web App.
