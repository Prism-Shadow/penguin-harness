# Interrupt and retry

Give each way of stepping in its own control, and say what was kept.

## Guidelines

- Esc stops the run, and the line it leaves says what was kept.
- A message sent mid-run waits for the next step; show it as queued until then.
- Let the person cancel one slow call without stopping the run.
- After a reconnect, mark what ran while the person was away, and never run it again.
- Retry from the step that failed, with everything before it kept.

## Do and don’t

**Do**

The person sees the edit stayed, and the run picks up after it.
**Don’t**

Nothing said the edit stayed, so the person asked for it again and it was made twice.
**Do**

The message is marked as waiting for the step to end.
**Don’t**

The message looks delivered while the agent works on without it.
**Do**

One slow call can be cancelled and the run goes on.
**Don’t**

To end one call, the person has to stop the whole run.

## Related

- [Tool calls](../flows/tool-calls.md)
- [Review and undo](../flows/review-and-undo.md)
- [Notifications](../flows/notification-hierarchy.md)
- [Prompt Input](../prompt-input.md)
- [Tool](../tool.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Four controls step into a run, and a reconnect marks what ran meanwhile. Stop (Esc) ends the run and keeps what was done. Steer sends a message the agent reads at its next step. Cancel ends one slow call while the run goes on. After a reconnect, the run picks up where it is, and what ran meanwhile is marked. Retry starts again from the step that failed. Each leaves a line that says what was kept.

**Use when**

- An agent runs for more than a few seconds and the person may want to change course.

**Don’t use when**

- The agent waits for a yes: see [Tool approval](../flows/tool-approval.md).
- The person wants to take back what was done: see [Review and undo](../flows/review-and-undo.md).

### Components used

- [Prompt Input](../prompt-input.md): `PromptInputSubmit` with `status="streaming"` and `onStop`.
- [Status](../status.md): the line Stop leaves.
- [Message](../message.md): a queued message, with its footer.
- [Tool](../tool.md) with `ToolAction`: Cancel on one call; the `output-cancelled` state.
- [Alert](../alert.md), and `AlertBanner` from it: retry and reconnect.
- [Separator](../separator.md): what ran while the person was away.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Running | `RUN_STARTED` | Stop in the composer, “Esc to stop” | The run ends or is stopped |
| Stopped | The client aborts; `RUN_FINISHED` or `RUN_ERROR` | “Stopped. The edit made so far is kept.”, Continue, Undo | The person continues or sends |
| Queued | The client holds the message | The message, faded, “Sends after this step”, Send now | `STEP_FINISHED`, then a new run with the message |
| Call cancelled | The client cancels one call; `TOOL_CALL_RESULT` | That call “Cancelled”; the run goes on | – |
| Reconnecting | The stream drops | A banner: “Reconnecting…”; nothing is resent | The stream resumes |
| Reconnected | `MESSAGES_SNAPSHOT` or `STATE_SNAPSHOT` | “While you were away · 3 steps”, marked once | – |
| Failed | `RUN_ERROR` | The error, what was kept, Retry | The person retries |

### Behaviour rules

Stop:

1. Esc, or the stop button, stops the run at once. The current call is cancelled; finished calls are kept.
2. The line Stop leaves says what was kept: “Stopped. The edit made so far is kept.”, with Continue and Undo the edit.
3. Offer Pause only if the runtime can hold a step and resume it exactly. Otherwise, Stop and Continue is the pause.

Steer:

4. A message sent while the agent works waits for the end of the current step. Show it in the conversation as queued, faded, with “Sends after this step”.
5. Offer Send now, which stops the current step and sends. Let the person edit or remove a queued message.

Cancel one call:

6. After 10 seconds, a call shows Cancel on its line. Cancel ends that call only; the agent is told and carries on.

Reconnect:

7. When the connection drops, say so and keep what is on screen. Never resend the last message.
8. On reconnect, fetch what ran meanwhile and mark it once: “While you were away · 3 steps”. Never run anything again.

Retry:

9. When a run fails, say why in plain words, and what was kept. Retry starts from the step that failed.
10. Retry an overloaded or rate-limited model by itself, with backoff, up to 3 times, saying so; then ask.

### Copy

| Moment | en | zh |
|---|---|---|
| Hint | Esc to stop | 按 Esc 停止 |
| Stopped | Stopped. The edit made so far is kept. | 已停止，已做的编辑保留。 |
| After stop | Continue / Undo the edit | 继续 / 撤销这处编辑 |
| Queued | Sends after this step · Send now | 这一步结束后发送 · 立即发送 |
| Cancelled call | Cancelled | 已取消 |
| Reconnecting | Connection lost. Reconnecting… | 连接已断开，正在重新连接… |
| Away | While you were away · 3 steps | 你离开期间 · 3 步 |
| Failed | The model is overloaded | 模型当前过载 |
| What was kept | Retried 3 times. The 2 edits so far are kept. | 已自动重试 3 次，之前的 2 处编辑都保留。 |
| Reconnected | Reconnected. | 已重新连接。 |
| Retry | Retry | 重试 |
