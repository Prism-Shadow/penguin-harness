# The Task Manager shows what runs first, and Machines is one quiet list

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/task-manager`, `library/machine`

[中文版](2026-12-25-tasks-and-machines-redrawn.zh.md)

You open the Task Manager to see what is running and to stop it. The page now starts with that, and each running row has a Stop button that keeps the conversation.

## Details

- Running conversations stand at the top, with the command or tool each one is at. Stop cuts off the reply. When no reply is in progress, it ends the commands that still run. Before, a conversation could only be stopped by archiving it.
- A conversation whose background command still runs counts as running, however long ago it last replied.
- Idle conversations are folded below, with the time each one was last active. They start open when nothing runs.
- The four large tiles are now one line of numbers.
- Rows no longer repeat the Agent, the session ID or "Started by you". The Agent shows when the list has more than one. IDs and PIDs are copied from the right-click menu.
- An administrator turns CPU and memory collection on and off in the More menu.
- On the Machines page, the machines share one list, and an empty list no longer repeats the Add machine button. Settings and Copy data directory are in each row's menu, for this machine too. A click on the row still opens its settings.
