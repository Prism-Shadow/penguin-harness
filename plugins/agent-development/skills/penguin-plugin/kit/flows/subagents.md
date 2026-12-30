# Sub-agents

Show which agent did what, and which one is asking.

1. Tree
2. Rolled-up status
3. Cost per agent
4. Who asks

## Guidelines

- Show every agent in one tree, under the agent that started it.
- Give a collapsed row the most urgent status under it.
- Name the agent in every approval it sends up.
- Show each agent’s cost on its row, not only the run’s total.

## Do and don’t

**Do**

The person sees the waiting approval without opening the row.
**Don’t**

The row says running while a sub-agent waits for the person.
**Do**

The person knows which agent wants to drop the table.
**Don’t**

Nothing names who asks, so the person stopped the Test runner, not the Migrator.
**Do**

The person sees the Fixer cost the most.
**Don’t**

With only a total, the person stopped the Researcher, and the Fixer kept spending.

## Related

- [Subagent Tree](../subagent-tree.md)
- [Subagent Chip](../subagent-chip.md)
- [Confirmation](../confirmation.md)
- [Tool approval](../flows/tool-approval.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

An agent can start other agents and hand each a side task. The person still talks to one conversation, but the work happens in several. They need to see which agents exist and who started whom, which one is waiting for them, what each one cost, and which agent wrote what they are reading.

**Use when**

- An agent starts sub-agents, in parallel or in a chain.
- A sub-agent can ask for an approval or a question while the person reads the lead’s conversation.

**Don’t use when**

- A tool runs a fixed program and returns: that is a tool call ([Tool results](../flows/tool-results.md)).
- Several independent sessions run side by side: that is a list of sessions, not one run.

### Components used

- [Subagent Tree](../subagent-tree.md): every agent of the run under the one that started it, with its status, cost and drill-in.
- [Subagent Chip](../subagent-chip.md): the row a sub-agent leaves in its parent’s conversation.
- [Confirmation](../confirmation.md): an approval brought up from a sub-agent, named after it.
- [Trace](../trace.md): a sub-agent’s steps, inline, when the person opens its chip in place.

### States

Keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events).

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Started | `SUBAGENT_STARTED` (`subagentRunId`, `name`, `parentSubagentRunId`, `parentToolCallId`) | A row in the tree under its parent; a chip in the parent’s conversation where the tool call started it | It finishes or fails |
| Running | the child’s own text and tool events | A spinner at the row’s end; the parent row rolls it up | `SUBAGENT_FINISHED` or `SUBAGENT_ERROR` |
| Waiting | `SUBAGENT_FINISHED` with `outcome: { type: "suspended", interruptIds }`, or an interrupt inside the child’s run | A warning dot on its row and on every collapsed row above it; the approval or question shown where the person is, named after the agent | The person answers |
| Done | `SUBAGENT_FINISHED` with `outcome: { type: "success" }` | No mark; the chip shows its result line | — |
| Failed | `SUBAGENT_ERROR` (`message`, `code`) | A failure mark; the parent’s next step says what it does instead | — |
| Stopped | the person or the parent stopped it | A stop mark | — |

### Behaviour rules

The tree:

1. Show every agent of a run in one tree, under the agent that started it (`parentSubagentRunId`). Start with the lead and its children open.
2. Use a tree, not side-by-side lanes. Lanes are for a fixed number of parallel siblings that the person compares; even then, keep the tree as the index.
3. Give each row a name and a short tag that tells two runs of the same agent apart.
4. Give a parent row the most urgent status in its subtree: waiting, then failed, running, stopped, done (`rollupSubagentStatus`). A collapsed row must still show an approval waiting under it.
5. Selecting a row opens that agent’s own conversation. Keep the tree visible beside it, with the row selected.

Approvals and questions:

6. Bring a sub-agent’s approval or question to where the person is: the lead’s conversation, and the queue of waiting approvals.
7. Name the agent in it: its name and avatar in the title (“Allow Migrator to run this command?”), and a link to its conversation.
8. Decide a sub-agent’s approval by the same rules as the lead’s ([Tool approval](../flows/tool-approval.md)). A rule the person saves applies to every agent of the run.

Attribution and cost:

9. Mark everything a sub-agent wrote into the lead’s conversation with its chip. Text without a chip is the lead’s.
10. Show each agent’s cost and time on its row, and the parent’s own cost apart from its children’s. Show the run’s total once, at the root.
11. When a sub-agent fails, show the failure on its row and let the parent’s next step say what it does instead. Don’t hide the failure because the parent recovered.

### Copy

| Moment | en | zh |
|---|---|---|
| Tree name | Sub-agents | 子 Agent |
| Lead | Lead | 主 Agent |
| Approval title | Allow {agent} to run this command? | 允许 {agent} 运行这条命令吗？ |
| Row read out | {agent}, Awaiting approval | {agent}，等待审批 |
| Chip, waiting | Waiting for approval | 等待审批 |
| Chip, failed | Failed: {reason} | 失败：{reason} |
| Open | Open {agent}’s conversation | 打开 {agent} 的对话 |
| Total | Total {cost} | 合计 {cost} |
