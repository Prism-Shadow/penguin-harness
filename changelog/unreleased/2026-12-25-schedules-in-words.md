# Scheduled tasks ask what to do and when, in words

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `web`, `server`, `cli`

[中文版](2026-12-25-schedules-in-words.zh.md)

- The form for a scheduled task asks what to do, then when: once, every day, on weekdays, every week or at an interval. A line below says when it runs next. The file name is chosen for you, and the task names the chat it posts to.
- A task can keep to days of the week. In its file that is `days = ["mon", "fri"]` beside `period = "1d"`; on the command line, `--days mon,fri`.
- The Scheduled tasks panel starts with this chat's tasks and lists the agent's other tasks below. A task is called by what it does, and every list says when in the same words, with its last run beside the next one.
- An Agent's page of scheduled tasks lists them the same way. When they can't be read, it says so and has a Retry button, and a task you switched shows its new state even when the list can't be read again.
- The Enabled switch has moved out of the form: a new task is on, and the switch on its row turns it off.

An earlier version does not know `days` and runs such a task every day.
