# Tool calls

Show each call as one line that says what it did, with the details a click away.

1. Reads in a row, as one line
2. A verb and what it acted on
3. A failure opens, and its row says what failed
4. Time so far, and Cancel for this call alone

## Guidelines

- Title a call with a verb and its object, as a person would say it: Read `src/auth/refresh.ts`, not `read_file`.
- Keep finished calls closed, and open one by itself only when it fails.
- Fold reads and searches in a row into one line with a count.
- On a call that runs past 10 seconds, show the time so far and a Cancel of its own.

## Do and don’t

**Do**

The person reads what happened.
**Don’t**

The person reads the tool’s internal name and its JSON.
**Do**

The edit is easy to find after six reads.
**Don’t**

Six reads bury the one edit that matters.

## Related

- [Tool](../tool.md)
- [Trace](../trace.md)
- [Elapsed Time](../elapsed-time.md)
- [Tool approval](../flows/tool-approval.md)
- [Interrupt and retry](../flows/interrupting.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Each tool call is one line that says what it did, in words, with its target in code face. Reads in a row fold into one line. A failed call opens itself with the error. A slow call shows how long it has run and can be cancelled on its own.

**Use when**

- An agent reads, edits, runs or fetches, and the person follows along.

**Don’t use when**

- The call waits for a yes: see [Tool approval](../flows/tool-approval.md).
- The person needs to step in on the whole run: see [Interrupt and retry](../flows/interrupting.md).

### Components used

- [Tool](../tool.md): one call, with `ToolHeader`, `ToolTitle`, `ToolDescription`, `ToolContent`, and `ToolAction` for Cancel.
- [Trace](../trace.md): the calls of one step, with groups.
- [Elapsed Time](../elapsed-time.md): how long a call has run.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Starting | `TOOL_CALL_START`, `TOOL_CALL_ARGS` | The line, pending, with the verb in -ing | `TOOL_CALL_END` |
| Running | `TOOL_CALL_END` | The line, with elapsed time after 10 seconds, and Cancel | `TOOL_CALL_RESULT` |
| Done | `TOOL_CALL_RESULT` | The verb in the past tense, and a short result (+2 −1, 6 files) | – |
| Failed | `TOOL_CALL_RESULT` with an error | The line opens itself; the error and its first lines show | – |
| Cancelled | The client cancels the call; `TOOL_CALL_RESULT` | “Cancelled”, and the run goes on | – |

### Behaviour rules

1. Title each call with a verb and its target: “Read `src/auth.ts`”, “Ran `pnpm test`”. Never the tool’s internal name or raw JSON.
2. Use the -ing form while it runs and the past tense once done.
3. Put a short result after the title: lines changed, files read, tests failed.
4. Fold reads and searches in a row into one line: “Read 6 files”, with each one inside.
5. Open a failed call by itself, showing the error. Keep the others closed.
6. After 10 seconds, show the elapsed time and a Cancel button on the line. Cancel ends that call only.
7. Keep the input and full output inside the line, one click away.

### Copy

| Moment | en | zh |
|---|---|---|
| Read | Read `{path}` | 读取了 `{path}` |
| Group | Read 6 files | 读取了 6 个文件 |
| Edit | Edited `{path}` | 编辑了 `{path}` |
| Run | Running `{cmd}` / Ran `{cmd}` | 正在运行 `{cmd}` / 运行了 `{cmd}` |
| Failed | 1 test failed | 1 个测试失败 |
| Cancel | Cancel | 取消 |
| Cancelled | Cancelled | 已取消 |
