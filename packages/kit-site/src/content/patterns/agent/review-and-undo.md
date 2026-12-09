## Summary

When the agent finishes, the person sees what changed first: the files and their diffs. They keep or undo each file, or all at once. Every prompt is a checkpoint; rewinding to one restores the code, the conversation, or both, and lists first what it can’t take back.

**Use when**

- An agent changed files, and the person decides what stays.

**Don't use when**

- Nothing changed: show the reply.
- The change is not yet made: see [Plan preview](/patterns/plan-preview).

## Components used

- [Changes](/docs/components/changes) with `ChangesAction`: the changed files, Undo all and Keep all.
- [Diff](/docs/components/diff) with `DiffActions`: one file’s patch, Undo and Keep.
- [Message](/docs/components/message): the checkpoint’s rewind button beside a prompt.
- [Dropdown Menu](/docs/components/dropdown-menu): the rewind options and the warning.

## The hero’s parts

1. The changed files, first
2. Keep or undo each file
3. A checkpoint at every prompt
4. What a rewind can’t take back

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Changes waiting | `RUN_FINISHED` | Changes, then the diffs, then the agent’s summary | Each file is kept or undone |
| Kept | Client action | The file marked Kept | – |
| Undone | Client action | The file restored and marked Undone | – |
| Rewinding | Client action on a checkpoint | The options, and what can’t be undone | The person picks one, or closes |
| Rewound | `MESSAGES_SNAPSHOT`, `STATE_SNAPSHOT` | The conversation and/or code as at that prompt | – |

## Behaviour rules

1. Lead with the changed files and their line counts, then each diff, then the agent’s summary.
2. Offer Keep and Undo per file, and Keep all and Undo all. Undo restores the file as it was before the agent’s edits, not before the person’s.
3. Leave unreviewed changes on disk, marked as unreviewed, until the person decides. Never hide them.
4. Make every prompt a checkpoint. Its rewind offers: restore code and conversation, code only, or conversation only.
5. Before a rewind, list what it can’t take back: commands that ran (their effects on files outside edits are not tracked), pushes, messages and deploys.
6. A rewind keeps the person’s own edits made after the checkpoint, or warns that it will overwrite them.

## Copy

| Moment | en | zh |
|---|---|---|
| Header | 3 files changed · Undo all / Keep all | 改动了 3 个文件 · 全部撤销 / 全部保留 |
| Per file | Undo / Keep | 撤销 / 保留 |
| Resolved | Kept / Undone | 已保留 / 已撤销 |
| Rewind title | Rewind to before this message | 回退到这条消息之前 |
| Options | Restore code and conversation / Restore code only / Restore conversation only | 恢复代码和对话 / 只恢复代码 / 只恢复对话 |
| Can’t undo | Can’t be undone: `{cmd}` ran after this point. | 无法撤销：`{cmd}` 已在这之后运行。 |

## References

- Claude Code, [Checkpointing](https://code.claude.com/docs/en/checkpointing): `/rewind` restores code and conversation, conversation, or code, or summarizes from there; Bash changes are not tracked.
- Visual Studio Code, [Review code edits](https://code.visualstudio.com/docs/agents/run/review-code-edits): Keep and Undo per file and per change; Restore Checkpoint.
- Cursor, [Checkpoints](https://cursor.com/docs/agent/overview): Restore Checkpoint reverts files only. The address now redirects to Cursor’s new documentation.
