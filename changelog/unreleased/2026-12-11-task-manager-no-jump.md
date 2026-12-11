# Task Manager: a click selects a row, an explicit button opens the conversation, and a refresh button

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `task-manager`, `web`
- **PR:** [#2174](https://github.com/Prism-Shadow/penguin-harness/pull/2174)

[中文版](2026-12-11-task-manager-no-jump.zh.md)

A click on a session row in the Task Manager used to leave the page for that conversation, and so did a click on a subagent's process row. A click now only selects the row, the way a process list does, and the selection stays through every refresh. A conversation opens only on request: through the open button at the end of the row's name (shown on hover, on focus, on the selected row and always on a touch screen), through Enter on the selected row, or through **Open session** in the row's context menu. Up and Down move the selection between rows, and Right and Left expand and fold a session's processes.

Each row's status now reads as plain text beside its status icon instead of a coloured pill. A pending approval is the only status drawn in the attention colour.

The page header has a **Refresh** button next to the view switcher. It reads the tree again at once and shows a spinner in place of its glyph while the read runs. The selection, the expanded rows and the scroll position stay as they were. The automatic refreshes continue alongside it: on every change announced on the event stream, and every 2.5 s while a session runs.
