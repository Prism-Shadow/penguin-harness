# The countdown of a retry has no gap, and an Agent is never shown by its id

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-wait-figure-agent-name.zh.md)

Two small things in a conversation: the sentence that counts down to the next attempt has no gap in the middle once the seconds have a single digit, and the row under the message box no longer shows an id such as `default_agent` while the page loads.

## Details

- From 10 to 9 seconds the rest of the sentence closes up. The buttons after it stay where they are.
- Until the Agents are read, a grey bar holds the place of the Agent's name. If this server doesn't know the Agent, the row leaves it out; its id is in the conversation's details.
- An Agent on another machine has the name it was last seen with there.
