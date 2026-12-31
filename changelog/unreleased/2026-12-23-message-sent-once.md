# A message is sent once, and words typed meanwhile stay

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2447](https://github.com/Prism-Shadow/penguin-harness/pull/2447)

[中文版](2026-12-23-message-sent-once.zh.md)

If you sent a message, switched to another Project before the server had answered, and came back, the message stood in the box again with Send ready, and Enter sent it a second time. Now Send waits until the first one has gone, and the box is then empty. If it did not go, the text stays and can be sent again.

Words typed after Enter used to vanish when the server had taken the message. Now only the message's own words leave the box. In a new chat, what you typed since goes along to the conversation that opens.

Enter in a new chat was ignored while the Project's models were still loading, and nothing said so. Now a line over the box says that the message waits, and it goes once they are in. If the list can't be read, it is asked for again.

## Details

- It covers a conversation and New chat, and tasks, goals and messages to a running answer.
- A file attached while a message goes to an answer that has just ended stays in the box. It used to disappear, or to go along with that message.
- While a message is on its way, another text can be sent from New chat or from a page opened again, also the same words. In the box that sent it, Send waits until the message has gone.
- A machine's models are read once per connection. If that fails, a message waiting for them stays in the box until the machine connects again.
- If you press New chat while a message is on its way, its draft in the sidebar goes away with it. Other drafts are not touched.
- If you edit a message that waits for the models, or leave the page, it is not sent. The text stays; if you left, a notice says so.
