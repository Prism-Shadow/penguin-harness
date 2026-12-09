## Summary

There are five ways to step into a run, and each has its own control. Stop (Esc) ends the run and keeps what was done. Steer sends a message the agent reads at its next step. Cancel ends one slow call while the run goes on. After a reconnect, the run picks up where it is, and what ran meanwhile is marked. Retry starts again from the step that failed. Each leaves a line that says what was kept.

**Use when**

- An agent runs for more than a few seconds and the person may want to change course.

**Don't use when**

- The agent waits for a yes: see [Tool approval](/patterns/tool-approval).
- The person wants to take back what was done: see [Review and undo](/patterns/review-and-undo).

## Components used

- [Prompt Input](/docs/components/prompt-input): `PromptInputSubmit` with `status="streaming"` and `onStop`.
- [Status](/docs/components/status): the line Stop leaves.
- [Message](/docs/components/message): a queued message, with its footer.
- [Tool](/docs/components/tool) with `ToolAction`: Cancel on one call; the `output-cancelled` state.
- [Alert](/docs/components/alert), and `AlertBanner` from it: retry and reconnect.
- [Separator](/docs/components/separator): what ran while the person was away.

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Running | `RUN_STARTED` | Stop in the composer, “Esc to stop” | The run ends or is stopped |
| Stopped | The client aborts; `RUN_FINISHED` or `RUN_ERROR` | “Stopped. The edit made so far is kept.”, Continue, Undo | The person continues or sends |
| Queued | The client holds the message | The message, faded, “Sends after this step”, Send now | `STEP_FINISHED`, then a new run with the message |
| Call cancelled | The client cancels one call; `TOOL_CALL_RESULT` | That call “Cancelled”; the run goes on | – |
| Reconnecting | The stream drops | A banner: “Reconnecting…”; nothing is resent | The stream resumes |
| Reconnected | `MESSAGES_SNAPSHOT` or `STATE_SNAPSHOT` | “While you were away · 3 steps”, marked once | – |
| Failed | `RUN_ERROR` | The error, what was kept, Retry | The person retries |

## Behaviour rules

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

## Copy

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
| What was kept | The 2 edits so far are kept. Retry repeats only the failed step. | 之前的 2 处编辑都保留。重试只重做失败的那一步。 |
| Reconnected | Reconnected. | 已重新连接。 |
| Retry | Retry | 重试 |

## References

- Claude Code, [Interactive mode](https://code.claude.com/docs/en/interactive-mode): Esc interrupts; messages typed while it works are queued; Ctrl+X Ctrl+K stops background sub-agents.
- Claude Code, [Sessions](https://code.claude.com/docs/en/sessions): `--continue` and `--resume`.
- Visual Studio Code, [Get the agent back on track](https://code.visualstudio.com/docs/agents/guides/get-agent-back-on-track): Add to Queue, Steer with Message, Stop and Send; steering waits for the current tool call.
- Cursor, [Agent overview](https://cursor.com/docs/agent/overview): queued messages that can be reordered; Send now steers at the next tool call.
