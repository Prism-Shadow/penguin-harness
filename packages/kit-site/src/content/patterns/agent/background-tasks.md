## Summary

The person can send a running task to the background and keep working. A task that waits for them is marked in the session list and in the app’s badge or the tab title, and notifies once. When the person comes back, a finished task opens on what it changed, not on its first step.

**Use when**

- A task runs for minutes, and the person leaves it to do something else, in the same app, another app or another device.

**Don’t use when**

- The task takes seconds: keep it in the conversation.
- You are choosing how loudly to tell the person something: see [Notifications](/patterns/notification-hierarchy).

## Components used

- [Status](/docs/components/status): running, waiting for approval, done, failed, on each row.
- [Changes](/docs/components/changes): the files a finished task changed.
- [Card](/docs/components/card): the summary.
- [Toast](/docs/components/toast): on the web, when the tab is open but not in front.

## States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Running | `RUN_STARTED`, `STEP_*` | The row, running, with elapsed time | The run waits, ends or fails |
| Needs you | `RUN_FINISHED` with an interrupt | The row marked Waiting for approval; the app badge counts it; one notification that says it needs you | The person answers |
| Finished | `RUN_FINISHED` | The row marked Done; one notification; the summary | The person opens it |
| Failed | `RUN_ERROR` | The row marked failed, with the error; one notification | The person opens it |

## Behaviour rules

1. Let the person send any running task to the background (Ctrl+B). It keeps running.
2. List background tasks with their state, in words: Running · 12 min, Waiting for approval, Done · 10:16, Failed.
3. Mark a task that waits for the person as Waiting for approval, never as still running. Count those in the app’s badge (desktop) or the tab title (web).
4. Notify only when a task needs the person, finishes or fails. Never for a step.
5. On desktop, notify through the system. On the web, change the tab title and, if the tab is open, show a toast. Ask before enabling browser notifications.
6. The notification says what the task needs: “Allow `pnpm publish`?”. Clicking it opens the task at that question.
7. Open a finished task on its summary: the changed files, the checks that ran, and “Review changes”. Fold its steps below.

## Copy

| Moment | en | zh |
|---|---|---|
| Detach | Run in background ⌃B | 转到后台 ⌃B |
| Row states | Running · 12 min / Waiting for approval / Done · 10:16 / Failed | 运行中 · 12 分钟 / 等待审批 / 已完成 · 10:16 / 失败 |
| Notification title | “{task}” needs you | 「{task}」需要你处理 |
| Notification body | Allow `{cmd}`? | 是否允许 `{cmd}`？ |
| Tab title | (1) Needs you · {task} | (1) 需要你处理 · {task} |
| Summary, finished | Finished in 14 min | 已完成，用时 14 分钟 |
| Summary, files | 3 files changed | 改动了 3 个文件 |
| Summary, checks | All 24 tests pass | 24 个测试全部通过 |
| Summary actions | Show all 86 steps / Review changes | 显示全部 86 步 / 审阅改动 |

## References

- Claude Code, [Interactive mode](https://code.claude.com/docs/en/interactive-mode): Ctrl+B moves a running Bash command or agent to the background.
- Claude Code, [Agent view](https://code.claude.com/docs/en/agent-view): Working, Needs input, Idle, Completed, Failed, Stopped.
- Claude Code, [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web): tasks that keep running after you leave.
