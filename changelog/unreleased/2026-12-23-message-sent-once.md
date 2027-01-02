# A message is sent once, and words typed meanwhile stay

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2447](https://github.com/Prism-Shadow/penguin-harness/pull/2447)

[中文版](2026-12-23-message-sent-once.zh.md)

If you sent a message, switched to another Project before the server had answered, and came back, the message stood in the box again and Enter sent it a second time. Now Send waits until the first one has gone, and the box is then empty. If it did not go, the text stays and can be sent again.

Words typed after Enter used to vanish when the server had taken the message. Now only the message's own words leave the box. In a new chat, what you typed since goes along to the conversation that opens.
