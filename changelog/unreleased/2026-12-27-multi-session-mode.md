# Multi-session mode: one conversation hands each task to a session of its own

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins/multi-session`, `packages/floe`, `packages/ui`, `packages/web-plugin`, `library/session`
- **PR:** [#2564](https://github.com/Prism-Shadow/penguin-harness/pull/2564)

[中文版](2026-12-27-multi-session-mode.zh.md)

## What changed

- **Multi-session mode** (`/multi-session`) is new, preinstalled on a new default agent. While it is on in a conversation, the agent asks in which folder each new task belongs, all tasks of a message in one form, and opens a session there for each. It gives the link and stays free to talk; it does not do the work itself. A folder that the message already names is not asked about. It does not run together with self-evolution mode: turning one on turns the other off.
- A **session board** in the reply shows how these sessions stand, in the columns Needs you, In progress, To check and Done, and keeps itself up to date. Each conversation has one; where it is named again, one line leads to it. A session can be stopped, marked as checked, answered and taken up again from it.
- A **button beside the panel toggles** of the conversation's toolbar opens the board in the side panel, wherever the conversation is scrolled, and shows how many sessions need you. It is there from the first session on.
- A session opened this way starts with the agent, model, thinking level, approval mode and sandbox of the conversation, cannot be given more, and cannot open further ones.
- Each such session reports itself whether it is done, has a question or failed, and is asked once if it ends without a report. The board shows a missing report as missing. After a server restart it still has every session and says which were cut off.
- `penguin worker` is the command behind it: `ask`, `new`, `list`, `stop` and `report`.
- Floe has a new block, `<Sessions />`: the sessions the conversation started, or those named by `ids`. A terminal or a messaging app shows a line of text in its place.
- For plugins: `ChatModule.liveBlocks` lets a web half draw one block of a reply from live data, and `ChatModule.toolbarPanels` puts a button in the conversation's toolbar that opens the plugin's dock panel. A dock panel's body is told its conversation (`sessionId`).
