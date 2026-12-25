# New chat keeps goal mode and its token budget

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2455](https://github.com/Prism-Shadow/penguin-harness/pull/2455)

[中文版](2026-12-24-new-chat-keeps-goal-mode.zh.md)

Goal mode set in New chat was off again after you opened a conversation and went back, and its token budget was gone too. Both now stay with the draft, like its folder, model and Skills: when you leave and come back, after a reload, and in a draft kept in the sidebar. They end when the goal is sent or you switch goal mode off. The "New chat" button starts without a goal, as it starts with the Project's own folder.
