# Verification

Let the person trust the work only as far as it was checked.

1. Verified
2. Assumed
3. Skipped
4. Next step

## Guidelines

- Name each check that passed: the command and its result.
- Write an assumption as an assumption, with what it rests on.
- Say what was skipped and why, instead of leaving it out.
- Offer the skipped check as the next step.

## Do and don’t

**Do**

The person can see which checks passed.
**Don’t**

“I’ve verified” with nothing to show how.

## Related

- [Trace](../trace.md)
- [Tool](../tool.md)
- [Citations](../flows/citations.md)
- [Tool results](../flows/tool-results.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

When an agent finishes, the person must decide whether to trust the work. The closing summary says what was checked and how (the command and its result), what was assumed and what the assumption rests on, and what was skipped and why. The skipped check is offered as the next step.

**Use when**

- An agent finishes a task that changed code, data or settings.

**Don’t use when**

- The agent answered a question and changed nothing: cite the sources instead ([Citations](../flows/citations.md)).

### Components used

- [Trace](../trace.md): one line per check, under a heading for each group.
- [Tool](../tool.md): the call each verified line points to.
- [Button](../button.md): the next step, as a pill.

### States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Verified | a `TOOL_CALL_RESULT` in this run for a check that passed | A success mark, the command, its result | — |
| Failed | a `TOOL_CALL_RESULT` in this run for a check that failed | The failure stays in the tool lines; the summary says it failed | The agent fixes it |
| Assumed | none: the agent writes it in the summary | A dashed mark and what it rests on | — |
| Skipped | none: the agent writes it in the summary | A slashed mark and why | The person runs it |

The summary itself streams as the last `TEXT_MESSAGE_START` … `TEXT_MESSAGE_END` before `RUN_FINISHED`.

### Behaviour rules

1. End a turn that changed something with three groups, in this order: Verified, Assumed, Skipped. Leave out an empty group.
2. Under Verified, name each check: the command or the action, and its result (“Ran `pnpm test src/auth`: 24 passed”). Link it to its tool line.
3. Only a check that ran in this turn and passed is verified. Never “I verified that everything works”.
4. Under Assumed, say what the agent took as true and what it rests on (“per `.env.example`”).
5. Under Skipped, list every check that applies and didn’t run, with the reason. Never leave a skipped check out.
6. Offer the first skipped check as a pill under the summary. It runs the check, or says what the person must do.
7. Keep marks neutral except a passed check’s: an assumption and a skip are not errors.

### Copy

| Moment | en | zh |
|---|---|---|
| Groups | Verified / Assumed / Skipped | 已验证 / 假设 / 已跳过 |
| Verified line | Ran `{command}`: {result} | 运行了 `{command}`：{result} |
| Assumed line | {assumption}, per `{source}` | {assumption}，依据 `{source}` |
| Skipped line | {check}: {reason} | {check}：{reason} |
| Next step | Run {check} | 运行 {check} |
