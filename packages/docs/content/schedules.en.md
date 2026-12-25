---
title: Scheduled tasks
description: Have an agent run a prompt on a schedule in a conversation, and manage those tasks from the conversation's Scheduled tasks panel.
---

A scheduled task sends a prompt to an agent at a set time, once or on a repeating period. A task bound to a conversation sends its prompt into that conversation, so the agent works with everything the conversation already holds. You create and manage these tasks in the conversation's **Scheduled tasks** panel.

> [!NOTE] Tasks that start a new Session
> A scheduled task can instead open a new Session each time it runs. You create those on the agent's settings page, which lists all of that agent's scheduled tasks, including the ones bound to conversations. See [Agents](/agents).

- To see a conversation's tasks, see [Open the Scheduled tasks panel](#open-the-scheduled-tasks-panel).
- To add a task, see [Create a task with AI](#create-a-task-with-ai) or [Create a task manually](#create-a-task-manually).
- To pause, change or remove a task, see [Turn a task on or off](#turn-a-task-on-or-off) and [Edit or delete a task](#edit-or-delete-a-task).
- To find a task that has finished, see [Finished tasks are archived](#finished-tasks-are-archived).

## Open the Scheduled tasks panel

The panel is one of the side panels of the chat page. It is available once the conversation has started: in a draft, it asks you to send the first message first.

1. Open the conversation.
2. In the top-right corner of the chat toolbar, select **Right sidebar** or **Bottom panel**. You can also use the **Shortcuts** launcher on the conversation's right edge.
3. Choose **Scheduled tasks**. If the side panel already shows other panels, select **Add panel** first.

The panel lists the tasks bound to **This chat** first, then the agent's other tasks: those that open a new conversation each time, or post to another one. The next to run comes first. From 10 tasks on, a search box and filters appear: the search box matches a task's file name and its prompt, and the filters are **All**, **Active** and **Paused**. Tasks that are done, missed or past their end time leave the list; see [Finished tasks are archived](#finished-tasks-are-archived). Each row shows what the task does (the first line of its prompt) and its schedule in plain words; a state is named only when the task is not active. Pointing at a task shows its whole prompt and its last run. A schedule reads, for example:

- "Every day at 8:00 AM · Next: tomorrow 8:00 AM"
- "Every 30 minutes"
- "Every weekday at 9:00 AM"
- "Every Monday and Friday at 9:00 AM"
- "One-off · Sep 3, 10:00 AM"

When a task fires while the conversation is still working, its prompt waits and is sent once the conversation is idle. Until then, the row carries a **Queued** badge. A task queues at most one run: further fire times during the wait do not stack up.

A task whose file cannot be used, for example because its conversation was deleted, shows under **All** only. Its row reads **Invalid** and gives the reason.

## Create a task with AI

Any member of the Project can create a task this way. The agent of this conversation creates the task and confirms the time it set.

1. Select **New scheduled task**, then **Let AI create it**. A member who cannot change tasks sees **Let AI create it** directly.
2. Describe what to schedule and when.
3. Select **Edit in this conversation**. The prompt appears in this conversation's composer.
4. Review the prompt, and send it when you are ready.

Nothing is sent until you press Send, and sending works like any message you type. The prompt goes into this conversation rather than a new one because a task created from inside a conversation is bound to that conversation.

### Start from a suggestion

While this conversation has no task, the panel offers four ready-made requests: **Daily brief**, **Weekly review**, **Follow-up reminder** and **Monitor for updates**. Select one to open the AI dialog with that request filled in, then continue from step 2.

## Create a task manually

**Before you begin:** only a Project owner can create a task manually.

1. Select **New scheduled task**, then **Fill in the form**.
2. Fill in the form:
   - **What to do**: what is sent to the agent on each run.
   - **When**: **Once**, **Every day**, **Weekdays**, **Every week** (on one or more days) or **At an interval**, and the time. The line below says when the task runs next. A one-off task needs a time that is still ahead, and the shortest interval is 5 minutes.
   - **Ends on** (optional): a repeating task stops after this day.
   - A task made in a conversation posts to that conversation. On the agent's settings page, **Where** offers a new chat each time or an existing chat.
3. Select **Create**. The new task is on, and its file name is chosen for you.

If the agent's machine runs an earlier version that does not know days of the week, the form leaves out **Weekdays**, and **Every week** takes one day only.

## Turn a task on or off

**Before you begin:** only a Project owner can turn a task on or off.

In the panel, use the switch on the task's row. The change takes effect at once: a scheduled task fires on the scheduler's clock, independent of any conversation's context.

## Edit or delete a task

**Before you begin:** only a Project owner can edit or delete a task.

1. In the panel, open the **More actions** menu on the task's row.
2. Select **Edit**, or select **Delete** and confirm.

## Finished tasks are archived

A task that can never fire again is moved out of the lists: a one-off task that has run, a one-off task whose time passed while the service was stopped, and a task past its end time. The scheduler moves its file, unchanged, into the agent's `agent_state/schedule/expired/` folder. A one-off task moves as soon as it runs. A task with a queued run moves once that run is sent.

An archived task leaves every list and count: this panel, the agent's **Schedules** tab and its card on the **Agents** page, the alarm clock mark, the schedules API and `penguin schedule ls`. The list of scheduled tasks in the agent's system prompt drops it from the next model context. The file stays on disk.

To bring a task back, edit the times in its file so it can fire again, then move the file back into `agent_state/schedule/`, named `<name>.toml`. An archived file carries a time suffix when an older copy was already in `expired/`; drop the suffix when you move it back. A file moved back with its times still past is archived again.

A task that is switched off, or whose conversation was deleted, is not archived: turn it back on or change its target, and it fires again.

## The alarm clock mark

In the sidebar's conversation list, a conversation shows an alarm clock icon while it has a bound task that still has a next fire time. The mark appears whichever agent the conversation belongs to and however the list is grouped. It shows no count.

A task has no next fire time when it is switched off, when it is past its end time, or when it is a one-off that has already run.

## When the list refreshes

The panel's list refreshes:

- When the panel comes to the front.
- When the window regains focus.
- When a task fires or is queued.
- When a conversation turn finishes.
- Every 30 seconds while the panel is visible.
- After every change.

The alarm clock mark reads the same list and refreshes with it, so the mark and the panel always agree.

## Limits

- A repeating task runs at most once every 5 minutes: the shortest period is 5 minutes. A shorter period makes the task invalid.
- Tasks run only while the PenguinHarness service is running.
- Missed runs are not made up. When a fire time passes while the service is stopped, a repeating task skips it and a one-off task is marked missed and archived.

## How it works

Each task is a TOML file under the agent's `agent_state/schedule/` directory. The file format is described in the [Configuration Reference](/configuration#schedules). The scheduler checks the files every 30 seconds, so a file you edit by hand takes effect at the next check. Archived tasks sit in the `expired/` subfolder, which the scheduler never reads.
