## Summary

Before the agent changes anything, it proposes a plan: the steps and the files they will change. The person edits it, sends it back with a comment, or approves it, and each approve button says how the agent runs next. A revised plan marks what changed. While it runs, the plan’s own steps are ticked off.

**Use when**

- A task touches several files or takes several steps, and the person wants to agree on the approach first.

**Don't use when**

- The task is one small edit: let the agent do it and review the change, see [Review and undo](/patterns/review-and-undo).
- The agent asks the person to choose between options: use [Questionnaire](/docs/components/questionnaire).

## Components used

- [Plan](/docs/components/plan): `PlanHeader`, `PlanSteps`, `PlanStep`, `PlanProgress`.
- [Badge](/docs/components/badge): New and Changed on a revised step.
- [Button](/docs/components/button) as pills, with [Kbd](/docs/components/kbd) for Ctrl+G.

## Proposed (the hero’s parts)

1. The steps
2. The files it will change
3. Nothing changes before approval
4. Edit, keep planning, or approve and say how it runs

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Planning | `RUN_STARTED`, read-only `TOOL_CALL_*` | Reads, and the plan streaming in | The plan is complete |
| Proposed | `STATE_SNAPSHOT` with the plan, `RUN_FINISHED` with an interrupt | Steps, files, “Nothing changes until you approve”, the buttons | The person acts |
| Revised | `STATE_DELTA` | “Version 2”, the comment it answers, New and Changed on steps | The person acts |
| Running | `RUN_STARTED` (resuming), `STEP_STARTED`, `STEP_FINISHED` | `PlanProgress`, the current step running, done steps ticked | All steps done |

## Behaviour rules

1. In plan mode, the agent only reads. No edit or command that changes anything runs before approval.
2. Show the steps, then the files each will change, before any edit.
3. Let the person edit the plan as text (Ctrl+G), or keep planning with a comment.
4. Name on each approve button how the agent runs next: “Approve, ask before edits” or “Approve, allow edits”. Never a bare OK.
5. When the agent revises a plan, number the version, quote the comment it answers, and mark steps New or Changed.
6. Once approved, keep the plan in view and tick its own steps as they finish. If the agent departs from it, say so in the plan.

## Copy

| Moment | en | zh |
|---|---|---|
| Files | Will change | 将改动 |
| Nothing yet | Nothing changes until you approve. | 批准之前不会改动任何文件。 |
| Buttons | Edit ⌃G / Keep planning / Approve, ask before edits / Approve, allow edits | 编辑 ⌃G / 继续规划 / 批准，编辑前询问 / 批准，放行编辑 |
| Revised | Version 2 · Revised after your comment: “{comment}” | 第 2 版 · 按你的意见修改：“{comment}” |
| Step marks | New / Changed | 新增 / 已修改 |
| Progress | 1 of 3 done | 已完成 1/3 |

## References

- Claude Code, [Permission modes](https://code.claude.com/docs/en/permission-modes): plan mode; approve with “Yes, and use auto mode”, “Yes, manually approve edits” or “No, keep planning”; Ctrl+G edits the plan.
- Visual Studio Code, [Planning](https://code.visualstudio.com/docs/agents/run/planning): a plan agent that proposes before it implements.
- Cursor, [Plan mode](https://cursor.com/docs/agent/plan-mode): an editable plan before building. The address now redirects to Cursor’s new documentation.
