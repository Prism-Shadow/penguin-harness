# Asking the user

A question should cost the person one click, not a paragraph.

1. Why it blocks
2. Choices
3. Another answer
4. Skip

## Guidelines

- Ask only when the work can’t go on without the answer.
- Say why it blocks, in one line under the question.
- Offer the likely answers as choices, the most likely first, with room for another.
- Say what the agent will do if the person skips.
- Ask in the conversation, never in a dialog over it.

## Do and don’t

**Do**

One click answers it, and the agent goes on.
**Don’t**

The person has to write the answer from nothing.
**Do**

The person can scroll up to check before answering.
**Don’t**

The person can’t scroll up to check while the dialog is open.

## Related

- [Questionnaire](../questionnaire.md)
- [Suggestions](../suggestions.md)
- [Tool approval](../flows/tool-approval.md)
- [Surfaces](../flows/choosing-a-surface.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

An agent sometimes can’t go on without a decision only the person can make. It asks one question in the conversation, says in one line why it is stuck, offers the likely answers as choices with the most likely first, leaves room for another answer, and says what it will do if the person skips.

**Use when**

- The agent pauses for a decision: which database, which of two fixes, what to name a thing.

**Don’t use when**

- The agent asks permission for an operation: see [Tool approval](../flows/tool-approval.md).
- The agent could find the answer itself by reading the code or running a command.

### Components used

- [Questionnaire](../questionnaire.md): the question, its choices, a free answer, Skip and Continue, with number keys.
- [Suggestions](../suggestions.md): one-tap replies after an answer, when there is no blocking question.

### States

Keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events).

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Asking | `RUN_FINISHED` with `outcome: { type: "interrupt", interrupts: [...] }`, the question in the interrupt | The questionnaire in the conversation; the waiting count rises | The person answers or skips |
| Answered | `RUN_STARTED` resuming with the answer | The question folds to the answer given | — |
| Skipped | `RUN_STARTED` resuming with no answer | The question folds to “Skipped” and the default the agent used | — |
| Run stopped | `RUN_ERROR`, or the run is cancelled | The question says it was not answered | — |

### Behaviour rules

1. Ask only when the work can’t go on without the answer and the agent can’t find it itself.
2. Ask one question at a time. A second question waits until the first is answered, unless they are independent and short.
3. Under the question, say in one line why it blocks (“`DATABASE_URL` isn’t set, so I can’t tell”).
4. Offer the likely answers as choices, two to four, the most likely first, each with a short reason when it isn’t obvious. Mark none as recommended unless the agent has evidence.
5. Always leave room for another answer.
6. Name the Skip button by what happens: “Skip, use Postgres”. If nothing sensible can happen without an answer, offer no Skip.
7. Ask in the conversation, never in a dialog over it. The person may need to read what came before.
8. Don’t take the focus when the question arrives; count it in the waiting queue, as approvals are.
9. After the answer, fold the question to one line with the answer, and go on.

### Copy

| Moment | en | zh |
|---|---|---|
| Free answer | Something else… | 其他… |
| Skip | Skip, {default} | 跳过，{default} |
| Submit | Continue | 继续 |
| Answered | Answered: {answer} | 已回答：{answer} |
| Skipped | Skipped. Used {default}. | 已跳过，使用了 {default}。 |
| Not answered | Not answered. The run stopped. | 未回答，运行已停止。 |
