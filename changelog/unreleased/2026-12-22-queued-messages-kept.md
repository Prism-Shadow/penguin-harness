# A sent message outlives the server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `session`, `platform`, `db`, `server`, `desktop`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2443](https://github.com/Prism-Shadow/penguin-harness/pull/2443)

[中文版](2026-12-22-queued-messages-kept.zh.md)

A message to a conversation is on disk before the server says it has it. When the server stops before a run has recorded the message, quitting the desktop app included, it returns to its sender's composer the next time they open the conversation. Before, it was gone.

## Details

- Each message a person sends has a row in the new `queued_messages` table until its records are in the Trace, which carry its id as `message_id`. A message the Trace holds never comes back, so none is sent twice.
- Nothing is sent by itself after a restart. The messages come back in the order they were sent, with images, audio clips and files. A message whose run failed before recording it, for example because its picture could not be saved, comes back too and leaves the conversation.
- Only its sender gets a message back. One sent with the local API token is offered to every member.
- The composer reads returned messages with `GET /api/sessions/:id/returned` and has them deleted once its draft holds them. With the conversation open on several devices, one box gets them.
- On a full disk a message is refused and stays in the composer, and a waiting one can't be taken back.
- The desktop app's question before it quits says that waiting messages will be back in their message boxes, and counts a person's messages only.
- Not kept: messages to a subagent that works in a conversation, and inputs the server sends for itself. Attachments that came back are gone after a reload, like any that were not sent.
