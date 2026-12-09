## Summary

The person can send a running task to the background and keep working. A task that waits for them is marked in the session list and in the app’s badge or the tab title, and notifies once. When the person comes back, a finished task opens on what it changed, not on its first step.

**Use when**

- A task runs for minutes, and the person leaves it to do something else, in the same app, another app or another device.

**Don't use when**

- The task takes seconds: keep it in the conversation.
- You are choosing how loudly to tell the person something: see [Notifications](/patterns/notification-hierarchy).

## Components used

- [Status](/docs/components/status): running, needs you, finished, failed, on each row.
- [Changes](/docs/components/changes): the files a finished task changed.
- [Card](/docs/components/card): the summary.
- [Toast](/docs/components/toast): on the web, when the tab is open but not in front.

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Running | `RUN_STARTED`, `STEP_*` | The row, running, with elapsed time | The run waits, ends or fails |
| Needs you | `RUN_FINISHED` with an interrupt | The row marked “Needs you”; the app badge counts it; one notification | The person answers |
| Finished | `RUN_FINISHED` | The row marked finished; one notification; the summary | The person opens it |
| Failed | `RUN_ERROR` | The row marked failed, with the error; one notification | The person opens it |

## Behaviour rules

1. Let the person send any running task to the background (Ctrl+B). It keeps running.
2. List background tasks with their state, in words: Running 12 min, Needs you, Finished, Failed.
3. Mark a task that waits for the person as “Needs you”, never as still running. Count those in the app’s badge (desktop) or the tab title (web).
4. Notify only when a task needs the person, finishes or fails. Never for a step.
5. On desktop, notify through the system. On the web, change the tab title and, if the tab is open, show a toast. Ask before enabling browser notifications.
6. The notification says what the task needs: “Allow `npm publish`?”. Clicking it opens the task at that question.
7. Open a finished task on its summary: the changed files, the checks that ran, and “Review changes”. Fold its steps below.

## Copy

| Moment | en | zh |
|---|---|---|
| Detach | Run in background ⌃B | 转到后台 ⌃B |
| Row states | Running · 12 min / Needs you / Finished / Failed | 运行中 · 12 分钟 / 需要你处理 / 已完成 / 失败 |
| Notification title | “{task}” needs you | 「{task}」需要你处理 |
| Notification body | Allow `{cmd}`? | 是否允许 `{cmd}`？ |
| Tab title | (1) Needs you · {task} | (1) 需要你处理 · {task} |
| Summary, finished | Finished in 14 min | 已完成，用时 14 分钟 |
| Summary, files | 3 files changed | 改动了 3 个文件 |
| Summary, checks | All 24 tests pass | 24 个测试全部通过 |
| Summary actions | Show all 86 steps / Review changes | 显示全部 86 步 / 审阅改动 |

## References

- Claude Code, [Interactive mode](https://code.claude.com/docs/en/interactive-mode): Ctrl+B runs a command or agent in the background.
- Claude Code, [Agent view](https://code.claude.com/docs/en/agent-view): Working, Needs input, Idle, Completed, Failed, Stopped.
- Claude Code, [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web): tasks that keep running after you leave.
- Visual Studio Code, [Agents overview](https://code.visualstudio.com/docs/agents/overview): OS notifications when a session needs confirmation; badges on the session list.
- Cursor, [Background agents](https://cursor.com/docs/background-agent): agents that run remotely and report back.
