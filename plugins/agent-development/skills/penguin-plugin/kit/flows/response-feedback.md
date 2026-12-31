# Feedback

Let the person rate, retry or branch without losing the response they had.

1. Edit to branch
2. Response actions
3. Versions

## Guidelines

- Put copy, rate and retry under the response they act on.
- Keep the earlier version when the person retries, with arrows between versions.
- Start a branch when the person edits a message, and keep the old one reachable.
- After a thumbs down, offer a few reasons to tap, never a required form.

## Do and don’t

**Do**

After a retry, the arrows bring the first response back.
**Don’t**

Retry replaced the first response, and the person can’t get it back.
**Do**

One tap says why, and the reason is optional.
**Don’t**

To rate one response, the person must fill in a form.

## Related

- [Message](../message.md)
- [Bubble](../bubble.md)
- [Copy Button](../copy-button.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

The person can copy a response, rate it, ask for another version, or edit their message and start over from there. None of these loses what they had: a retry adds a version, an edit starts a branch, and the arrows move between them. Bad response asks why with a few reasons to tap, never a required form.

**Use when**

- A conversation with a model shows responses the person may want to rate, retry or branch.

**Don’t use when**

- The response changed files or ran commands: a retry can’t undo those. Offer a checkpoint rewind instead, and say what it restores.

### Components used

- [Message](../message.md): the response and its footer of actions.
- [Button](../button.md): icon buttons with names and tooltips.
- [Bubble](../bubble.md): the person’s message, with Edit.
- [Copy Button](../copy-button.md): copy with its confirmation.
- [Suggestions](../suggestions.md): the reasons to tap after Bad response.

### States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Idle | `RUN_FINISHED` | Copy, Good response, Bad response, Retry, under the response | — |
| Rated | none: the client records it and sends it on (the draft `META` event, `metaType` `thumbs_up` / `thumbs_down`, with the reason in `payload`) | The thumb is pressed; after Bad response, a row of reasons to tap, optional | The person presses it again, taps a reason, or moves on |
| Retrying | a new `RUN_STARTED` for the same input | A new version streams in place; the arrows show `2 / 2` | Its `RUN_FINISHED` |
| Versions | more than one run for one message | `‹ 2 / 3 ›` in the footer | — |
| Branched | a new `RUN_STARTED` with `parentRunId`, from the edited message | A new branch from that message; the message shows `‹ 2 / 2 ›` | — |

### Behaviour rules

1. Put the actions under the response they act on: Copy, Good response, Bad response, Retry, in that order. Icon buttons, each with a name and a tooltip.
2. Show the actions on the last response always, and on earlier ones on hover or focus.
3. Retry adds a version. Never replace the response: show `‹ 2 / 2 ›` and keep every version.
4. Editing a message starts a branch from it. Show the arrows on the message; the old branch stays as it was.
5. If the turn ran tools that changed something, Retry and Edit say they don’t undo those changes, and offer the checkpoint.
6. Bad response shows a row of two to four reasons to tap, and a way to say more. Nothing is required, and the person can carry on without answering.
7. A rating changes nothing on screen but the pressed thumb (and, after Bad response, the reasons). Never thank the person in a toast.

### Copy

| Moment | en | zh |
|---|---|---|
| Actions | Copy / Good response / Bad response / Retry | 复制 / 回复得好 / 回复得不好 / 重试 |
| Versions | Previous version / Next version / {current} / {total} | 上一个版本 / 下一个版本 / {current} / {total} |
| Edit message | Edit | 编辑 |
| Reasons | What was wrong? / Not correct / Didn’t follow the request / Too long | 哪里不好？/ 不正确 / 没有按要求做 / 太长 |
| Tools ran | Retrying won’t undo the 2 files it changed. | 重试不会撤销它改动的 2 个文件。 |
