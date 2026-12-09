## Summary

The person can copy a response, rate it, ask for another version, or edit their prompt and start over from there. None of these loses what they had: a retry adds a version, an edit starts a branch, and the arrows move between them. A thumbs down asks why with a few reasons to tap, never a required form.

**Use when**

- A conversation with a model shows responses the person may want to rate, retry or branch.

**Don't use when**

- The response changed files or ran commands: a retry can't undo those. Offer a checkpoint rewind instead, and say what it restores.

## Components used

- [Message](/docs/components/message): the response and its footer of actions.
- [Button](/docs/components/button): icon buttons with names and tooltips.
- [Bubble](/docs/components/bubble): the person's prompt, with Edit.
- [Copy Button](/docs/components/copy-button): copy with its confirmation.

## States

| State | Trigger | On screen | Ends when |
|---|---|---|---|
| Idle | the response finished | Copy, thumbs up, thumbs down, Retry, under the response | — |
| Rated up | thumbs up | The thumb is pressed | The person presses it again |
| Rated down | thumbs down | The thumb is pressed; a row of reasons to tap, optional | A reason is tapped, or the person moves on |
| Retrying | Retry | A new version streams in place; the arrows show `2 / 2` | It finishes |
| Versions | more than one version | `‹ 2 / 3 ›` in the footer | — |
| Branched | the person edits a prompt and sends it | A new branch from that prompt; the prompt shows `‹ 2 / 2 ›` | — |

## Behaviour rules

1. Put the actions under the response they act on: Copy, thumbs up, thumbs down, Retry, in that order. Icon buttons, each with a name and a tooltip.
2. Show the actions on the last response always, and on earlier ones on hover or focus.
3. Retry adds a version. Never replace the response: show `‹ 2 / 2 ›` and keep every version.
4. Editing a prompt starts a branch from it. Show the arrows on the prompt; the old branch stays as it was.
5. If the turn ran tools that changed something, Retry and Edit say they don't undo those changes, and offer the checkpoint.
6. A thumbs down shows a row of two to four reasons to tap, and a way to say more. Nothing is required, and the person can carry on without answering.
7. A rating changes nothing on screen but the pressed thumb. Never thank the person in a toast.

## Copy

| Moment | en | zh |
|---|---|---|
| Actions | Copy / Good response / Bad response / Retry | 复制 / 回答得好 / 回答得不好 / 重试 |
| Versions | Previous version / Next version · `{current} / {total}` | 上一个版本 / 下一个版本 · `{current} / {total}` |
| Edit prompt | Edit | 编辑 |
| Reasons | What was wrong? · Not correct · Didn’t follow the request · Too long | 哪里不好？· 不正确 · 没有按要求做 · 太长 |
| Tools ran | Retrying won’t undo the 2 files it changed. | 重试不会撤销它改动的 2 个文件。 |

## References

- Apple, [Human Interface Guidelines: Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai): refining results and giving feedback.
- AI Elements, [Message](https://ui.shadcn.com/docs/ai-elements/message): actions and branches under a message.
- assistant-ui, [Docs](https://www.assistant-ui.com/docs): branching on edit and regenerate.
- Shape of AI, [AI UX patterns](https://www.shapeof.ai/): regenerate and branches. Linked and cited only: CC BY-NC-SA.
