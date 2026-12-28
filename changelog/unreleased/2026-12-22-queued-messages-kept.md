# A sent message outlives the server

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `session`, `platform`, `db`, `server`, `desktop`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2443](https://github.com/Prism-Shadow/penguin-harness/pull/2443)

[中文版](2026-12-22-queued-messages-kept.zh.md)

A message to a conversation is on disk before the server says it has it. When the server stops before a run has recorded the message, quitting the desktop app included, it returns to its sender's composer the next time they open the conversation. Before, it was gone.

## Details

- Steering, follow-ups and the message a run begins with were kept in memory until the run recorded them. A run that waits for a slow MCP server could take seconds to do so. Each message a person sends to a conversation now has a row in the new `queued_messages` table, until a run has recorded it or it is recalled. While the disk refuses part of the conversation, the row stays until all of it is saved.
- After a restart nothing is sent by itself: the run the messages were for is over. All of them come back at once, in the order they were sent, with images, audio clips and files, also into a page that stayed open. A goal's message comes back as plain words.
- A message that a run was given just before the stop is looked up in the Trace, however many runs were stopped before it. It comes back only when the Trace does not hold it, so it is never sent twice. While the Trace can't be read, the message is not offered; it comes back, also into an open page, once the Trace can be read.
- A message comes back to the person who sent it. Nobody else of the Project gets it or is told of it. This includes steering that a stopped run never delivered, which used to go to whoever had the conversation open. A message sent with the local API token has no such person: it is offered to every member who opens the conversation.
- A message whose run fails before recording it, for example because its picture could not be saved, comes back in the same way and leaves the conversation.
- The composer reads a returned message first (`GET /api/sessions/:id/steer/:steerId`) and has it deleted once its draft holds it. A page that closes in between used to lose it. A request that did not get through is repeated. With the conversation open on several devices or in several windows, only one message box gets the message.
- Attachments that came back are in the composer only: a reload before sending drops them, as it drops any attachment.
- Known limit: with the same conversation open in two windows of one browser, only one box shows a returned message, and both windows store one draft. If you type in the other window, its text replaces the stored draft. The message is then only in the box that shows it, and is lost if that window closes or reloads before you send it.
- On a full disk a message is refused, and stays in the composer. It used to be taken and to live in memory only.
- If the answer to a message is lost and the server stops as well, the words can stand in the composer twice: they never left it, and they come back.
- The desktop app's question before it quits says that waiting messages will be back in their message boxes. It counts a person's messages only.
- Messages to a subagent that works in a conversation are not kept: when the server stops before the subagent has taken one, it is gone, as before. Inputs the server sends for itself, such as a schedule's, are not kept either. `penguin` in the terminal does not show returned messages; they wait for the Web App.
