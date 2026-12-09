## Summary

Some models think before they answer. The thinking streams first and can run for minutes, and it is not the answer. It gets one quiet line with a live timer, its text streams under it in muted type, and it folds to “Thought for 12s” once the answer starts. When the model doesn't share its thinking, the line says so.

**Use when**

- The model streams reasoning (`REASONING_*` events), or reports that it reasoned without sharing it.

**Don't use when**

- The agent narrates what it will do next (“I’ll run the tests”): that is part of the answer.
- You show a plan the person approves: that is a plan, not reasoning.

## Components used

- [Reasoning](/docs/components/reasoning): the line, the timer, the folding and the muted, indented text.
- [Trace](/docs/components/trace): the line sits with the turn's tool calls.

## States

Keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events). The `THINKING_*` events are deprecated in favour of these.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Thinking | `REASONING_START`, `REASONING_MESSAGE_START`, `REASONING_MESSAGE_CONTENT` | “Thinking” with a live timer, open, the text streaming under it | `REASONING_MESSAGE_END` |
| Answering | `REASONING_END`, then `TEXT_MESSAGE_START` | The line folds to “Thought for 12s” | — |
| Opened | the person opens it | The full thinking, muted and indented, above the answer | The person closes it |
| Hidden | `REASONING_ENCRYPTED_VALUE`, or reasoning tokens with no content | “Thought for 12s”, opening to one line saying the model doesn't share its thinking | — |
| Stopped | the run stopped while thinking | “Thought for 12s”, with what streamed so far | — |

## Behaviour rules

1. Open the line while the thinking streams, with a live timer: the person sees work happening.
2. Fold it one second after the answer starts. If the person opened or closed it themselves, leave it as they set it.
3. Name the folded line by its duration: “Thought for 12s”. Under one second, “Thought briefly”.
4. Set the thinking in muted text, indented under the line, never in the answer's style or inside the answer's bubble.
5. Keep the thinking out of copy, export and the next prompt unless the person asks for it.
6. When the model doesn't share its thinking, keep the line and its duration, and open it to one sentence saying so. Never show an empty panel or invented text.
7. When the run stops mid-thought, keep what streamed and the duration. Never show a spinner after the stop.
8. Show one reasoning line per stretch of thinking. When the model thinks between tool calls, each stretch gets its own line, in order with the calls.

## Copy

| Moment | en | zh |
|---|---|---|
| Streaming | Thinking | 思考中 |
| Folded | Thought for `{duration}` | 思考了 `{duration}` |
| Under a second | Thought briefly | 简单思考了一下 |
| Hidden | This model doesn’t share its thinking. | 这个模型不公开思考内容。 |

## References

- AI Elements, [Reasoning](https://ui.shadcn.com/docs/ai-elements/reasoning) and [Chain of Thought](https://ui.shadcn.com/docs/ai-elements/chain-of-thought): the line, auto-open while streaming, auto-close after.
- AG-UI, [Events](https://docs.ag-ui.com/concepts/events): `ReasoningStart`, `ReasoningMessageContent`, `ReasoningEnd` and `ReasoningEncryptedValue`.
- Shape of AI, [Stream of Thought](https://www.shapeof.ai/patterns/stream-of-thought): showing reasoning without mistaking it for the answer. Linked and cited only: its content is CC BY-NC-SA.
