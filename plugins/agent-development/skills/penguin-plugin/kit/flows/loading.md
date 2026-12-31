# Loading

Show nothing for a short wait, and more the longer it runs.

## Guidelines

- Show nothing for a wait under 1 second.
- Draw a skeleton in the shape of what is coming, and put a spinner in the control for an action.
- Past 3 seconds, show progress and say what is happening.
- Past 10 seconds, let the person leave, and tell them when it is done.
- Keep the space the content will take, so nothing jumps when it arrives.

## Do and don’t

**Do**

The rows’ shape is there before the rows.
**Don’t**

A spinner hides the shape, and the page jumps when rows arrive.
**Do**

The spinner sits in the button; the rest stays usable.
**Don’t**

An overlay blocks the whole form for one save.
**Do**

It says what is done and what is left.
**Don’t**

“Please wait” says neither how far along it is nor how long is left.

## Related

- [Skeleton](../skeleton.md)
- [Spinner](../spinner.md)
- [Progress](../progress.md)
- [Staged progress](../staged-progress.md)
- [Degraded service](../flows/degraded-service.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

How much a wait shows depends on how long it lasts. Under a second, show nothing: an indicator that flashes makes the product feel slower. From one to three seconds, draw a skeleton where content is coming, or a spinner inside the control that started an action. Past three seconds, show progress and say what is happening. Past ten, let the person leave and tell them when it is done. Whatever shows keeps the space the content will take.

**Use when**

- Content, a page or a panel is on its way.
- An action the person started has not finished.

**Don’t use when**

- An agent is working on a turn: the conversation shows that with its own parts ([Message](../message.md), [Tool](../tool.md), [Reasoning](../reasoning.md)).
- The wait ended in an error: see [Degraded service](../flows/degraded-service.md).

### Components used

- [Skeleton](../skeleton.md): placeholders in the shape of the content.
- [Spinner](../spinner.md): inside a button, a row or an input addon, for an action.
- [Progress](../progress.md): a known amount, with `ProgressLabel` and `ProgressValue`.
- [Staged progress](../staged-progress.md): a task with named steps.
- [Toast](../toast.md): the notice when a task the person left finishes.

### States

| Wait | What shows | Where |
|---|---|---|
| Under 1 s | Nothing | — |
| 1–3 s, content | A skeleton in the shape of what is coming | In the content’s place |
| 1–3 s, action | A spinner, and the verb in the -ing form | In the control that started it |
| 3–10 s | Progress (an amount or steps) and a line saying what is happening | In place |
| Over 10 s | Progress, a time left when it can be estimated, and a way to leave (Run in background) | In place; a toast when done |
| Done | The content | In place, with no animation |

### Behaviour rules

1. Wait 1 second before showing any loading indicator. If the content arrives first, show nothing. Once shown, keep an indicator for at least 500 ms so it doesn’t flicker.
2. For content whose layout is known (a list, a table, a card), draw a `Skeleton` in the same shape and the same height. For content whose layout is unknown, use a spinner centred in the reserved space.
3. For an action, put the `Spinner` inside the control that started it (`data-icon="inline-start"`), change the label to the -ing form (“Saving…”) and disable only that control. Leave the rest of the page usable.
4. Never cover a page, a form or a panel with an overlay spinner.
5. Past 3 seconds, if the amount is known, show `Progress` with what is done and what is left (“1,240 of 3,000 files”); if the task has named steps, show `StagedProgress`. Add a line that says what is happening (“Indexing the workspace”).
6. Past 10 seconds, offer a way to leave (“Run in background”) and keep the task running. When it finishes, tell the person with a toast that opens the result.
7. Reserve the content’s space while it loads, so nothing below it moves when it arrives.
8. Mark the loading region `aria-busy="true"` and announce the result once through a `role="status"` region; the spinner itself is `role="status"` with the label “Loading”.
9. A skeleton pulses; under reduced motion it is static.
10. Never say “Please wait” or “Loading…” alone past 3 seconds. Say what is happening.

### Copy

| Moment | en | zh |
|---|---|---|
| Action in progress | Saving… | 正在保存… |
| Task with an amount | 1,240 of 3,000 files | 3,000 个文件中的 1,240 个 |
| What is happening | Indexing the workspace | 正在为工作区建立索引 |
| Time left | About 4 minutes left | 大约还需 4 分钟 |
| Leave | Run in background | 在后台运行 |
| Done, after leaving | Indexing finished · Open | 索引已完成 · 打开 |
