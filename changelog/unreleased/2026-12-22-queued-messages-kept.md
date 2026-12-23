# A sent message outlives the server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `platform`, `db`, `server`

[中文版](2026-12-22-queued-messages-kept.zh.md)

A message to a conversation is on disk before the server says it has it. When the server stops before a run has recorded the message, quitting the desktop app included, it returns to its sender's composer the next time they open the conversation. Before, it was gone.

## Details

- Steering, follow-ups and the message a run begins with were kept in memory until the run recorded them. A run that waits for a slow MCP server could take seconds to do so. Each message a person sends to a conversation now has a row in the new `queued_messages` table, until a run has recorded it or it is recalled.
- After a restart nothing is sent by itself: the run the messages were for is over. All of them come back at once, in the order they were sent and with images and files. A goal's message comes back as plain words.
- A message that a run was given just before the stop is looked up in the Trace, however many runs were stopped before it. It comes back only when the Trace does not hold it, so it is never sent twice.
- Several messages that come back at once now keep their order in the composer, also when the server stops while the page is open. They used to be reversed. One that cannot be read at first keeps none of the others waiting and takes its place seconds later.
- A message comes back to the person who sent it, and to nobody else of the Project. This includes steering that a stopped run never delivered, which used to go to whoever had the conversation open. A message sent with the local API token has no such person: it is offered to every member who opens the conversation.
- The composer reads a returned message first (`GET /api/sessions/:id/steer/:steerId`) and has it deleted once its draft holds it. A page that closes in between used to lose it. A request that did not get through is repeated, and of several devices with the conversation open only one gets the message.
- Attachments that came back are in the composer only: a reload before sending drops them, as it drops any attachment.
- A message delivered or taken back while the disk was full does not come back once there is room.
- `GET /api/sessions/:id/sent/:messageKey` also finds such a message after a restart, so a page that never got the answer doesn't offer it a second time.
- The desktop app's question before it quits says that waiting messages will be back in their message boxes. It counts a person's messages only.
- Messages to a subagent that works in a conversation are not kept: when the server stops before the subagent has taken one, it is gone, as before. Inputs the server sends for itself, such as a schedule's, are not kept either. `penguin` in the terminal does not show returned messages; they wait for the Web App.
