## Summary

When an agent finishes, the person must decide whether to trust the work. The closing summary says what was checked and how (the command and its result), what was assumed and what the assumption rests on, and what was skipped and why. The skipped check is offered as the next step.

**Use when**

- An agent finishes a task that changed code, data or settings.

**Don't use when**

- The agent answered a question and changed nothing: cite the sources instead ([Citations](/patterns/citations)).

## Components used

- [Trace](/docs/components/trace): one line per check, under a heading for each group.
- [Tool](/docs/components/tool): the call each verified line points to.
- [Button](/docs/components/button): the next step, as a pill.

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Verified | a `TOOL_CALL_RESULT` in this run for a check that passed | A success mark, the command, its result | — |
| Failed | a `TOOL_CALL_RESULT` in this run for a check that failed | The failure stays in the tool lines; the summary says it failed | The agent fixes it |
| Assumed | none: the agent writes it in the summary | A dashed mark and what it rests on | — |
| Skipped | none: the agent writes it in the summary | A slashed mark and why | The person runs it |

The summary itself streams as the last `TEXT_MESSAGE_START` … `TEXT_MESSAGE_END` before `RUN_FINISHED`.

## Behaviour rules

1. End a turn that changed something with three groups, in this order: Verified, Assumed, Skipped. Leave out an empty group.
2. Under Verified, name each check: the command or the action, and its result (“Ran `pnpm test src/auth`: 24 passed”). Link it to its tool line.
3. Only a check that ran in this turn and passed is verified. Never “I verified that everything works”.
4. Under Assumed, say what the agent took as true and what it rests on (“per `.env.example`”).
5. Under Skipped, list every check that applies and didn't run, with the reason. Never leave a skipped check out.
6. Offer the first skipped check as a pill under the summary. It runs the check, or says what the person must do.
7. Keep marks neutral except a passed check's: an assumption and a skip are not errors.

## Copy

| Moment | en | zh |
|---|---|---|
| Groups | Verified / Assumed / Skipped | 已验证 / 假设 / 已跳过 |
| Verified line | Ran `{command}`: {result} | 运行了 `{command}`：{result} |
| Assumed line | {assumption}, per `{source}` | {assumption}，依据 `{source}` |
| Skipped line | {check}: {reason} | {check}：{reason} |
| Next step | Run {check} | 运行 {check} |

## References

- SetProduct, [AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns): confidence and gaps in the result.
- Smashing Magazine, [Designing for agentic AI](https://www.smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/): the confidence signal.
- Google PAIR, [Guidebook patterns](https://pair.withgoogle.com/guidebook-v2/patterns): calibrating trust. Linked and cited only: CC BY-NC-SA.
