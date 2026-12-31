# Cost and usage

Show what the session costs as it runs, and pause at the limit the person set.

## Guidelines

- Show the session’s cost so far beside the composer, against its limit.
- Warn once at 80% of the limit, on the cost itself, not in a dialog.
- At the limit, pause after the current step, keep the work, and ask before spending more.
- Break the cost down by tool and sub-agent.

## Do and don’t

**Do**

The run pauses between steps, and the person decides.
**Don’t**

The run dies halfway through an edit.
**Do**

The warning sits on the cost and the run goes on.
**Don’t**

A dialog stops the person to tell them a number.
**Do**

The person sees Bash costs more than reading files.
**Don’t**

With only a total, the person guessed and cut file reads, not Bash.

## Related

- [Usage Bar](../usage-bar.md)
- [Context](../context.md)
- [Prompt Input](../prompt-input.md)
- [Interrupt and retry](../flows/interrupting.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

The composer shows what the session has cost so far, against the limit the person set. At 80% the number warns, once. At the limit the run pauses between steps, keeps its work, and asks before spending more. A breakdown by tool and sub-agent shows where the money went.

**Use when**

- Runs are billed by usage, and the person or their team sets a limit.

**Don’t use when**

- You need to show how full the context window is: see [Context](../context.md).
- Usage is flat-rate with no limit: show the plan’s quota in settings instead.

### Components used

- [Prompt Input](../prompt-input.md): the cost beside the submit button, in tabular figures.
- [Alert](../alert.md) and pill [Buttons](../button.md): the pause at the limit.
- [Usage Bar](../usage-bar.md): cost by tool and sub-agent.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Running | `RUN_STARTED`, `CUSTOM` (`name: "usage"`) after each step | `$0.42 / $2.00`, updated after each step | 80% |
| Near | Same | The cost with a warning icon, in the foreground colour | The limit |
| At the limit | `RUN_FINISHED` with an interrupt after a step | “Paused at your $2.00 limit”, what was kept, End here and Raise and continue | The person decides |
| Raised | `RUN_STARTED` (resuming) | The new limit | – |
| Ended | – | The run ends; work is kept | – |

### Behaviour rules

1. Show the session’s cost so far beside the composer, against its limit, in the account’s currency, with tabular figures. Update it after each step, not each token.
2. At 80% of the limit, mark the number with a warning icon. Once, with no dialog, and the run goes on.
3. At the limit, finish the current step, then pause. Never stop in the middle of an edit or a command.
4. The pause says what was kept and offers End here and a raise with the new amount: “Raise to $4.00 and continue”.
5. A raise applies to this session only, unless the person changes it in settings.
6. Break the cost down by replies and thinking, each tool, and each sub-agent, with amounts.
7. A limit set by an organization is named as such, and only an admin can raise it.

### Copy

| Moment | en | zh |
|---|---|---|
| Meter | $0.42 / $2.00 | $0.42 / $2.00 |
| Near | Near the limit | 接近上限 |
| Paused | Paused at your $2.00 limit | 已在 $2.00 上限处暂停 |
| Kept | The run paused between steps. The 3 edits so far are kept. | 运行在两步之间暂停，之前的 3 处编辑都保留。 |
| Actions | End here / Raise to $4.00 and continue | 到此为止 / 上限提到 $4.00 并继续 |
| Breakdown | This session / Replies and thinking / Bash / File reads / Sub-agent “Researcher” | 本会话 / 回复与思考 / Bash / 读取文件 / 子 Agent「Researcher」 |
| Org limit | Your organization’s limit. Ask an admin to raise it. | 这是组织设的上限，请联系管理员提高。 |
