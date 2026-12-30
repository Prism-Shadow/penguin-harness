# Plan preview

Show the plan before the agent acts, and let the person change it before saying yes.

1. The steps
2. The files it will change
3. Nothing changes before approval
4. Edit, keep planning, or approve and say how it runs

## Guidelines

- Show the steps and the files they will change before any edit.
- Let the person edit the plan, or send it back with a comment, before approving.
- Name on each approve button how the agent runs next: asking before edits, or not.
- When the agent revises a plan, mark the steps that changed.
- While it runs, tick off the plan’s own steps.

## Do and don’t

**Do**

The person picks how the agent runs once approved.
**Don’t**

“OK” doesn’t say whether edits will ask first.
**Do**

The person reads only what changed.
**Don’t**

Nothing marks what changed, so the person asked again for what step 2 already does.
**Do**

The person sees which step the agent is on.
**Don’t**

The approved plan is gone once it starts.

## Related

- [Plan](../plan.md)
- [Permission modes](../flows/permission-modes.md)
- [Review and undo](../flows/review-and-undo.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Before the agent changes anything, it proposes a plan: the steps and the files they will change. The person edits it, sends it back with a comment, or approves it, and each approve button says how the agent runs next. A revised plan marks what changed. While it runs, the plan’s own steps are ticked off.

**Use when**

- A task touches several files or takes several steps, and the person wants to agree on the approach first.

**Don’t use when**

- The task is one small edit: let the agent do it and review the change, see [Review and undo](../flows/review-and-undo.md).
- The agent asks the person to choose between options: use [Questionnaire](../questionnaire.md).

### Components used

- [Plan](../plan.md): `PlanHeader`, `PlanSteps`, `PlanStep`, `PlanProgress`.
- [Badge](../badge.md): New and Changed on a revised step.
- [Button](../button.md) as pills, with [Kbd](../kbd.md) for Ctrl+G.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Planning | `RUN_STARTED`, read-only `TOOL_CALL_*` | Reads, and the plan streaming in | The plan is complete |
| Proposed | `STATE_SNAPSHOT` with the plan, `RUN_FINISHED` with an interrupt | Steps, files, “Nothing changes until you approve”, the buttons | The person acts |
| Revised | `STATE_DELTA` | “Version 2”, the comment it answers, New and Changed on steps | The person acts |
| Running | `RUN_STARTED` (resuming), `STEP_STARTED`, `STEP_FINISHED` | `PlanProgress`, the current step running, done steps ticked | All steps done |

### Behaviour rules

1. In plan mode, the agent only reads. No edit or command that changes anything runs before approval.
2. Show the steps, then the files each will change, before any edit.
3. Let the person edit the plan as text (Ctrl+G), or keep planning with a comment.
4. Name on each approve button how the agent runs next: “Approve, ask before edits” or “Approve, allow edits”. Never a bare OK.
5. When the agent revises a plan, number the version, quote the comment it answers, and mark steps New or Changed.
6. Once approved, keep the plan in view and tick its own steps as they finish. If the agent departs from it, say so in the plan.

### Copy

| Moment | en | zh |
|---|---|---|
| Files | Will change | 将改动 |
| Nothing yet | Nothing changes until you approve. | 批准之前不会改动任何文件。 |
| Buttons | Edit ⌃G / Keep planning / Approve, ask before edits / Approve, allow edits | 编辑 ⌃G / 继续规划 / 批准，编辑前询问 / 批准，放行编辑 |
| Version | Version 2 | 第 2 版 |
| Revised | Revised after your comment: “{comment}” | 根据你的意见修改：「{comment}」 |
| Step marks | New / Changed | 新增 / 已修改 |
| Progress | 1 of 3 done | 已完成 1/3 |
