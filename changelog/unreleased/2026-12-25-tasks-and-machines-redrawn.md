# The Task Manager shows what runs first, and Machines is one quiet list

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/task-manager`, `library/machine`, `library/session`

[中文版](2026-12-25-tasks-and-machines-redrawn.zh.md)

You open the Task Manager to see what is running and to stop it. The page now starts with that, and each running row has a Stop button that keeps the conversation.

## Details

- Running conversations stand at the top, with the command or tool each one is at. It has a line of its own, so the name of an app no longer cuts it short. Stop cuts off the reply. When only background commands or subagents still work, the button says "Stop command" or "Stop subagent" and ends them. Before, a conversation could only be stopped by archiving it.
- The number of processes at the top and on a row counts the ones still at work. One that has ended is no longer counted.
- A conversation whose background command or subagent still works counts as running, however long ago it last replied.
- A click on a conversation that waits for an approval opens it at the question, wherever you had left its transcript.
- Idle conversations are folded below, with the time each one was last active. They start open when nothing runs.
- The four large tiles are now one line of numbers.
- Rows no longer repeat the Agent, the session ID or "Started by you". The Agent shows when the list has more than one. IDs and PIDs are copied from the right-click menu.
- An administrator turns CPU and memory collection on and off in the More menu.
- On the Machines page, the machines share one list, and an empty list no longer repeats the Add machine button. Settings and Copy data directory are in each row's menu, for this machine too. A click on the row still opens its settings.
- A machine whose server is off has a Start server button in place of a Use button that couldn't be pressed. While a machine reconnects, Retry now is the only button.
