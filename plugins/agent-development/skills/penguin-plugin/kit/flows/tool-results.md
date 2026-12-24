# Tool results

Keep tool calls out of the answer’s way until one fails or needs the person.

1. Folded calls
2. Failed call, open
3. Result card

## Guidelines

- Show each call as one line: what ran and how it ended.
- Fold a run of reads or searches into one line, like “Read 6 files”.
- Keep a failed call open, with its output exactly as the tool printed it.
- Draw a card only for a result the person acts on, with at most two actions.

## Do and don’t

**Do**

The answer stays in view.
**Don’t**

File contents push the answer out of view.
**Do**

The person sees why the test failed without a click.
**Don’t**

The failure is folded away, so the person has to ask what broke.

## Related

- [Tool](../tool.md)
- [Trace](../trace.md)
- [Changes](../changes.md)
- [Tool approval](../flows/tool-approval.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

An agent turn is mostly tool calls: reads, searches, commands, edits. Each one leaves a line in the conversation that says what ran and how it ended, and opens to the input and output. Calls of one kind fold into one line, a failure stays open, and a card is drawn only for a result the person acts on, such as changed files to review.

**Use when**

- You render tool calls in a transcript.
- You decide whether a tool’s result gets its own card.

**Don’t use when**

- The call waits for the person’s yes: see [Tool approval](../flows/tool-approval.md).
- The tool started another agent: see [Sub-agents](../flows/subagents.md).

### Components used

- [Tool](../tool.md): one call as a line, opening to its input and output.
- [Trace](../trace.md): the turn’s lines, and a group line that folds several calls.
- [Code Block](../code-block.md): output, verbatim.
- [Changes](../changes.md): the card for edited files.

### States

Keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events).

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Arguments arriving | `TOOL_CALL_START`, `TOOL_CALL_ARGS` | The line, pending, with the tool’s name | `TOOL_CALL_END` |
| Running | `TOOL_CALL_END` | The line shimmers; a timer after 2s | `TOOL_CALL_RESULT` |
| Done | `TOOL_CALL_RESULT` | The line in the past tense, with a short outcome (“24 passed”), closed | — |
| Failed | `TOOL_CALL_RESULT` whose content reports an error | The line in ink with a failure mark, open on the output | — |
| Denied | the person or a rule denied it | See [Tool approval](../flows/tool-approval.md) | — |
| Result for the person | `TOOL_CALL_RESULT` of a tool whose result has a card | The card, under the line | The person acts on it |

### Behaviour rules

The line:

1. One line per call: the verb in the past tense once done (Ran, Read, Edited, Searched) and the object in the code face. Never the tool’s internal name alone.
2. After the line, a short outcome when the tool gives one: “24 passed”, “3 matches”, “+12 −3”.
3. Fold consecutive calls of the same kind (reads, searches, listings) into one line with a count: “Read 6 files”. It opens to one line per call.
4. Never fold a failure, an edit or a command that changed something into a group.

Output:

5. Show output as the tool printed it, in a code well, never paraphrased. Cut long output to its first and last lines with a count of the lines left out, and a way to see all of it.
6. Keep a failed call open, with its output. Keep a successful call closed.
7. Show the input when the line opens: the full command, path or query.

Cards:

8. Draw a card only for a result the person acts on: files to review, a preview to open, a choice to make. Everything else stays a line.
9. A card has a title and at most two actions, at its end. It never repeats what the line above already says.
10. Put the agent’s own words about the result after the lines, not inside the card.

### Copy

| Moment | en | zh |
|---|---|---|
| Command, done | Ran `{command}` | 运行了 `{command}` |
| Command, running | Running `{command}` | 正在运行 `{command}` |
| Command, ran and failed | Ran `{command}` {failed} failed | 运行了 `{command}` {failed} 个失败 |
| Command, couldn’t start | Couldn’t run `{command}` | 无法运行 `{command}` |
| Reads, folded | Read {count} files | 读取了 {count} 个文件 |
| Search, folded | Searched {count} times | 搜索了 {count} 次 |
| Edit | Edited `{path}` | 编辑了 `{path}` |
| Output cut | {count} more lines | 还有 {count} 行 |
| Edits card | {count} files changed · Review | 改动了 {count} 个文件 · 审查 |
