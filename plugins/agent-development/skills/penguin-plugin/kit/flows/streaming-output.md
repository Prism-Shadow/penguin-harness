# Streaming

Follow new text only while the reader is at the end, and never move what they are reading.

## Guidelines

- Follow new text only while the reader is at the end; once they scroll up, stay put.
- While the view stays put, show a button that goes back to the end.
- Draw a code block as code from its first line, before its closing fence arrives.
- Stream command output into a box of its own that follows its own end.
- Mark a file as being written until its edit ends.

## Do and don’t

**Do**

The view stays where the reader is, and a button leads to the new text.
**Don’t**

The view jumped to the new text, and the paragraph being read is gone.
**Do**

The unfinished block is already code.
**Don’t**

The reader sees backticks until the block closes.
**Do**

The log scrolls in its own box.
**Don’t**

The whole log lands in the conversation.

## Related

- [Message Scroller](../message-scroller.md)
- [Markdown](../markdown.md)
- [Log View](../log-view.md)
- [Diff](../diff.md)
- [Tool calls](../flows/tool-calls.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

New text follows the reader only while they are at the end. Once they scroll up, nothing they are reading moves, and a “Jump to latest” button brings them back. Code blocks, logs and diffs render as they stream, not after.

**Use when**

- A reply, a command’s output or a diff arrives over seconds or minutes.

**Don’t use when**

- The output arrives at once: render it.
- The person needs the result only, not the progress: show a status line, see [Tool calls](../flows/tool-calls.md).

### Components used

- [Message Scroller](../message-scroller.md) with `MessageScrollerButton`: the follow and the jump.
- [Markdown](../markdown.md) with `streaming`: closes an open code fence while it streams.
- [Log View](../log-view.md): a running command’s output, in a box of fixed height, `highlightLast`.
- [Diff](../diff.md): a patch as it is written.
- [Tool](../tool.md): the line that holds the log.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Following | `TEXT_MESSAGE_CONTENT`, `TOOL_CALL_ARGS` | The view stays at the end as text arrives | The person scrolls up |
| Reading | Same | The view holds still; “Jump to latest” shows | The person jumps or scrolls back to the end |
| Code block open | `TEXT_MESSAGE_CONTENT` inside a fence | The block renders as code, closed for now | The fence closes |
| Log running | `CUSTOM` (`name: "tool_output"`) per chunk | Lines append inside the tool’s box; the last line is marked | `TOOL_CALL_RESULT` when the command exits |
| Diff writing | `TOOL_CALL_ARGS` of an edit | The patch grows, with a “Writing” spinner | `TOOL_CALL_END` |

### Behaviour rules

1. Follow new content only while the reader is within a line of the end.
2. When they scroll up, stop following at once, and never move the text they are on.
3. Show “Jump to latest” while new content arrives below; it returns them to following.
4. Render a code block as code while it streams: close an open fence for the render, never show raw backticks.
5. Keep a running log inside its tool line, at a fixed height, wrapped, with the newest line marked. Never paste a long log into the reply.
6. Stream a diff as a diff, marked as still writing, and only offer Keep or Undo once it is complete.
7. Announce streaming to screen readers politely (`aria-live="polite"`), at the end of each block, not per token.

### Copy

| Moment | en | zh |
|---|---|---|
| Jump | Jump to latest | 跳到最新 |
| Diff writing | Writing | 正在写入 |
| Log running | Running `pnpm test src/auth` | 正在运行 `pnpm test src/auth` |
