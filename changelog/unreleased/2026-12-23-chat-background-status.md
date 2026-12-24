# The conversation shows the subagents that work in the background

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `ui`
- **PR:** [#2474](https://github.com/Prism-Shadow/penguin-harness/pull/2474)

[中文版](2026-12-23-chat-background-status.zh.md)

- While a subagent runs in the background, a line on the composer's top edge shows its title, what it is doing now, how long it has been at work, and a Stop button. Clicking the line opens the agents panel on that subagent.
- Several background subagents fold into one line with their number and a "Stop all" button; clicking it lists them one per line, all of them where the window has the room; a list that scrolls shows half a row at its foot while there is more below. Each line tells running, waiting, awaiting approval, done, failed and stopped apart.
- The line stays in view while the conversation scrolls, comes back after a reload, and leaves when the last subagent is over.
- The title is the `description` of the `run_subagent` call, or the Agent's name if there is none. The prompt is never shown there.
- The agents panel no longer opens by itself for a background subagent. For one the reply waits for, it still does, but not on narrow windows and not over the file panel.
- The line, the subagent's row in the conversation and the agents panel show the same state, and the line and the panel the same time. A subagent that is only waiting no longer looks finished in the panel.
- In the conversation, the row of a subagent that waits, failed or was stopped now has a mark that says so.
- Stopping a subagent keeps the time it had been at work, both on its line and at the top of the conversation.
- The background count at the top of a conversation now counts commands only, since the new line shows the subagents.
