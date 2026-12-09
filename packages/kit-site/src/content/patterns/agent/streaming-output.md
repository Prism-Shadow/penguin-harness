## Summary

New text follows the reader only while they are at the end. Once they scroll up, nothing they are reading moves, and a “Jump to latest” button brings them back. Code blocks, logs and diffs render as they stream, not after.

**Use when**

- A reply, a command’s output or a diff arrives over seconds or minutes.

**Don't use when**

- The output arrives at once: render it.
- The person needs the result only, not the progress: show a status line, see [Tool calls](/patterns/tool-calls).

## Components used

- [Message Scroller](/docs/components/message-scroller) with `MessageScrollerButton`: the follow and the jump.
- [Markdown](/docs/components/markdown) with `streaming`: closes an open code fence while it streams.
- [Log View](/docs/components/log-view): a running command’s output, in a box of fixed height, `highlightLast`.
- [Diff](/docs/components/diff): a patch as it is written.
- [Tool](/docs/components/tool): the line that holds the log.

## States

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Following | `TEXT_MESSAGE_CONTENT`, `TOOL_CALL_ARGS` | The view stays at the end as text arrives | The person scrolls up |
| Reading | Same | The view holds still; “Jump to latest” shows | The person jumps or scrolls back to the end |
| Code block open | `TEXT_MESSAGE_CONTENT` inside a fence | The block renders as code, closed for now | The fence closes |
| Log running | `TOOL_CALL_RESULT` chunks (or a custom event) | Lines append inside the tool’s box; the last line is marked | The command exits |
| Diff writing | `TOOL_CALL_ARGS` of an edit | The patch grows, with a “Writing” spinner | `TOOL_CALL_END` |

## Behaviour rules

1. Follow new content only while the reader is within a line of the end.
2. When they scroll up, stop following at once, and never move the text they are on.
3. Show “Jump to latest” while new content arrives below; it returns them to following.
4. Render a code block as code while it streams: close an open fence for the render, never show raw backticks.
5. Keep a running log inside its tool line, at a fixed height, wrapped, with the newest line marked. Never paste a long log into the reply.
6. Stream a diff as a diff, marked as still writing, and only offer Keep or Undo once it is complete.
7. Announce streaming to screen readers politely, at the end of each block, not per token.

## Copy

| Moment | en | zh |
|---|---|---|
| Jump | Jump to latest | 跳到最新 |
| Diff writing | Writing | 正在写入 |
| Log running | Running `npm test` | 正在运行 `npm test` |

## References

- Claude Code, [Fullscreen](https://code.claude.com/docs/en/fullscreen): the transcript keeps the reader’s place when they scroll back.
- Visual Studio Code, [Chat overview](https://code.visualstudio.com/docs/agents/run/chat-view): responses stream with collapsible tool output.
- Cursor, [Terminal](https://cursor.com/docs/agent/tools/terminal): command output streams inline. The address now redirects to Cursor’s new documentation.
