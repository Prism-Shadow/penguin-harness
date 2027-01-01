# The first message of a new conversation waits for its Agent

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[中文版](2027-01-01-first-message-waits-for-agent.zh.md)

On the new-chat page, a message sent before the Agent list had loaded was dropped without a word: the text stayed in the input box, no conversation started, and nothing was sent later. The message is now held and goes out once the Agent is known.

## Details

- The page shows the same note as for a message that waits for the Project's new chat defaults.
- Editing the message, or going to choose another Agent or folder, takes the send back.
