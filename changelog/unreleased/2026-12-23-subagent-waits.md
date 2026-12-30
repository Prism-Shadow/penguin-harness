# A subagent that waits for you is marked, and its question has room

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`

[中文版](2026-12-23-subagent-waits.zh.md)

In a narrow or low window the Agents panel gave all its room to the call graph, so a subagent's request for approval could be neither seen nor answered. A low panel now shows one line with a list of the subagents and their tasks, and the conversation gets the rest. A subagent that waits wears the sidebar's hourglass, in the list, in the call graph, on the panel's tab and on the panel button. The conversation's title bar says "Waiting for you" also after the main reply has ended. A press on these words, on the mark in the panel or on the panel's tab goes to the request, and so does the panel button while the panel is closed. While you read another subagent, the panel stays where it is. The row that a subagent in the background leaves in the conversation says "Running" until the subagent has ended; until now it looked finished at once.
