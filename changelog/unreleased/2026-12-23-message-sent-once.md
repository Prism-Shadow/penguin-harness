# A message is sent once, and words typed meanwhile stay

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2447](https://github.com/Prism-Shadow/penguin-harness/pull/2447)

[中文版](2026-12-23-message-sent-once.zh.md)

If you sent a message, switched to another Project before the server had answered, and came back, the message stood in the box again and Enter sent it a second time. Now Send waits until the first one has gone, and the box is then empty. If it did not go, the text stays and can be sent again.

Words typed after Enter used to vanish when the server had taken the message. Now only the message's own words leave the box. In a new chat, what you typed since goes along to the conversation that opens.

Enter in a new chat was ignored while the Project's models were still loading. Now a line over the box says that the message waits, and it goes once they are in; a list that can't be read is asked for again. If you edit the message or leave the page meanwhile, it is not sent and the text stays; if you left, a notice says so.
