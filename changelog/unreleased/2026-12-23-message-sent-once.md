# A message is sent once, and never dropped without a word

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-23-message-sent-once.zh.md)

If you sent a message, went on to other conversations before the server had answered, and came back, the message could stand in the box again with Send ready, and a second Enter sent it twice. Now Send waits until the first one has gone, and the box is then empty. If it did not go, the text stays and can be sent again.

Enter in a new chat was ignored while its Agent or its models were still loading, and nothing said so. Now the message waits for them and goes once they are in. If they don't come within 15 seconds, a notice says that the message was not sent; the text stays in the box.

## Details

- It covers a conversation and New chat, and tasks, goals and messages to a running answer.
- Another text can be sent at once while the first one is on its way.
- If you leave a new chat while its message still waits, nothing is sent. A notice says so, and the text stays as a draft.
