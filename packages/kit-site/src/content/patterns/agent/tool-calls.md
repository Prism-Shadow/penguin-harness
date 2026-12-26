## Summary

Each tool call is one line that says what it did, in words, with its target in code face. Reads in a row fold into one line. A failed call opens itself with the error. A slow call shows how long it has run and can be cancelled on its own.

**Use when**

- An agent reads, edits, runs or fetches, and the person follows along.

**Don’t use when**

- The call waits for a yes: see [Tool approval](/patterns/tool-approval).
- The person needs to step in on the whole run: see [Interrupt and retry](/patterns/interrupting).

## Components used

- [Tool](/docs/components/tool): one call, with `ToolHeader`, `ToolTitle`, `ToolDescription`, `ToolContent`, and `ToolAction` for Cancel.
- [Trace](/docs/components/trace): the calls of one step, with groups.
- [Elapsed Time](/docs/components/elapsed-time): how long a call has run.

## States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Starting | `TOOL_CALL_START`, `TOOL_CALL_ARGS` | The line, pending, with the verb in -ing | `TOOL_CALL_END` |
| Running | `TOOL_CALL_END` | The line, with elapsed time after 10 seconds, and Cancel | `TOOL_CALL_RESULT` |
| Done | `TOOL_CALL_RESULT` | The verb in the past tense, and a short result (+2 −1, 6 files) | – |
| Failed | `TOOL_CALL_RESULT` with an error | The line opens itself; the error and its first lines show | – |
| Cancelled | The client cancels the call; `TOOL_CALL_RESULT` | “Cancelled”, and the run goes on | – |

## Behaviour rules

1. Title each call with a verb and its target: “Read `src/auth.ts`”, “Ran `pnpm test`”. Never the tool’s internal name or raw JSON.
2. Use the -ing form while it runs and the past tense once done.
3. Put a short result after the title: lines changed, files read, tests failed.
4. Fold reads and searches in a row into one line: “Read 6 files”, with each one inside.
5. Open a failed call by itself, showing the error. Keep the others closed.
6. After 10 seconds, show the elapsed time and a Cancel button on the line. Cancel ends that call only.
7. Keep the input and full output inside the line, one click away.

## Copy

| Moment | en | zh |
|---|---|---|
| Read | Read `{path}` | 读取了 `{path}` |
| Group | Read 6 files | 读取了 6 个文件 |
| Edit | Edited `{path}` | 编辑了 `{path}` |
| Run | Running `{cmd}` / Ran `{cmd}` | 正在运行 `{cmd}` / 运行了 `{cmd}` |
| Failed | 1 test failed | 1 个测试失败 |
| Cancel | Cancel | 取消 |
| Cancelled | Cancelled | 已取消 |

## References

- Claude Code, [Interactive mode](https://code.claude.com/docs/en/interactive-mode): Ctrl+O toggles the transcript viewer, which shows each tool call in detail.
- Visual Studio Code, [Use tools with agents](https://code.visualstudio.com/docs/agents/run/tools): each call collapsible, with its input and output.
