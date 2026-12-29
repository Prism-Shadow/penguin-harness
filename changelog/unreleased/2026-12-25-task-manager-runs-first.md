# The Task Manager shows what runs first, with a Stop on each row

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/task-manager`

[中文版](2026-12-25-task-manager-runs-first.zh.md)

You open the Task Manager to see what is running and to stop it. The page now starts with that, and each running row has a Stop button that keeps the conversation.

## Details

- Running conversations stand at the top, with the command or tool each one is at on a line of its own. Stop cuts off the reply. When only background commands or subagents still work, the button says "Stop command" or "Stop subagent" and ends them. Before, a conversation could only be stopped by archiving it.
- A conversation whose background command or subagent still works counts as running, however long ago it last replied. The number of processes counts the ones still at work.
- Idle conversations are folded below, with the time each one was last active. They start open when nothing runs.
- The four large tiles are now one line of numbers, and rows no longer repeat the Agent, the session ID or "Started by you". The Agent shows when the list has more than one. IDs and PIDs are copied from the right-click menu.
- An administrator turns CPU and memory collection on and off in the More menu, for everyone on the server. Before, turning it off meant going to Settings.
