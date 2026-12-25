# Tool approval

Allow what this one command needs, and nothing more.

1. Command
2. Scope
3. The rule it saves
4. Shortcuts: Y allows, N denies
5. Queue: J opens the next request

## Guidelines

- Show the command the agent will run, never its summary of it.
- Start at the narrowest scope and let the person widen it.
- When a scope saves a rule, show what the rule matches.
- When a deny rule matches, block the call without asking and name the rule.

## Do and don’t

**Do**

The person sees `rm -rf` before saying yes.
**Don’t**

The person approves a sentence, not the command.
**Do**

The person sees `git push` isn’t covered.
**Don’t**

“Always allow git” also allows `git push`.
**Do**

The person is never asked to override their own rule.
**Don’t**

One click would undo the person’s own deny rule.

## Related

- [Confirmation](../confirmation.md)
- [Permission rule](../permission-rule.md)
- [Tool](../tool.md)
- [Notifications](../flows/notification-hierarchy.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

An agent that runs commands, edits files or fetches pages asks first, unless a rule already decides. The question shows the exact operation, offers a scope (only this time, this session, this project, always) that starts at the narrowest, and says which rule a wider scope would save and what that rule would match. Deny rules win over allow rules. Every saved rule can be found and removed later. The keyboard decides as fast as the mouse: Y, N, a digit for the scope, and J to the next call that waits.

**Use when**

- An agent’s tool call needs a person’s yes before it runs: a shell command, a file write outside the project, a fetch from a new domain.
- You are building the settings page where a person reviews and removes what they allowed.

**Don’t use when**

- The agent asks the person a question to choose a path, not to permit an operation: use [Questionnaire](../questionnaire.md).
- The app reports something that already happened: see [Notification hierarchy](../flows/notification-hierarchy.md).

### Components used

- [Tool](../tool.md): the call’s line, with its input and result.
- [Confirmation](../confirmation.md): the question, the exact operation in `ConfirmationRequest`, the scope in `ConfirmationScope`, Deny and Allow with `decision`, and the outcome.
- [Confirmation](../confirmation.md) as `ConfirmationQueue` and `ConfirmationQueueNext`: J and K between calls that wait, and how many wait.
- [Permission Rule](../permission-rule.md): the rule a scope saves, the commands it matches, and the list of saved rules.
- [Code Block](../code-block.md): the command, verbatim.
- [Toast](../toast.md): Undo after a rule is removed.

### States

What the person sees for each state of a tool call, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Arguments arriving | `TOOL_CALL_START`, `TOOL_CALL_ARGS` | The tool line, pending. No question yet: the arguments are not final | `TOOL_CALL_END` |
| Decided by a rule | `TOOL_CALL_END` | No question. The line runs, or shows blocked, and names the rule | `TOOL_CALL_RESULT` |
| Waiting for approval | `TOOL_CALL_END`, then `RUN_FINISHED` with an interrupt outcome | The question: the exact operation, the scope, Deny and Allow. The queue counts it | The person decides; a new run resumes with the decision |
| Allowed | `RUN_STARTED` (resuming), `TOOL_CALL_RESULT` | The outcome line names the scope; the result fills the tool line | The result arrives |
| Denied | `RUN_STARTED` (resuming) | The outcome line says denied; the agent is told and carries on without it | The agent’s next step |
| Run stopped while waiting | `RUN_ERROR`, or the run is cancelled | The question gives way to a line saying it was not decided | Never turns into Allowed |

### Behaviour rules

How a call is decided:

1. Check the saved rules in this order: deny, then ask, then allow. The first match decides, and a narrower allow rule never overrides a matching deny rule. Only when nothing matches, and the mode does not decide, ask the person.
2. If an ask rule matches, ask every time and offer only “Only this time”: an ask rule exists so the call is never approved for longer.
3. Show the exact operation: the full command, path or URL, verbatim, in a code block. Never only the agent’s summary of it; where that shows at all, it stands under the operation, small, and says it is the agent’s. Keep line breaks and blanks, show a mark such as `U+202E` for a character nobody would see, and when the block scrolls, say under it how many lines are below. Show an edit as one change, what goes and what comes, and say nothing twice. Right under the question, over the call, say what the person has to know: that a path leads outside the workspace, or that some characters are marks. Where a long call has pushed that out of sight, the buttons’ row says that a warning stands above, and brings it. If the arguments, or the place a path leads to, change after the question appears, withdraw it and ask again.
4. Start the scope at “Only this time”. The person widens it; never preselect a wider scope.
5. Offer only the scopes the runtime keeps: this call, this session (kept in memory, gone when the session ends), this project (saved to the project’s rules) and every project (saved to the person’s rules).
6. For any scope wider than this session, name the rule it saves, in mono, and show commands it would and would not match. Save the narrowest rule that covers the request: the program and its subcommand, then `*` after a space, so `Bash(pnpm test *)` matches `pnpm test src/auth` and not `pnpm testing`.
7. Split a compound command (`&&`, `;`, `|`) and check each part. An “always” approval saves one rule per part, and the preview lists each.
8. When several calls wait, show each as its own question with its own command. Approve several at once only for calls of the same tool, at “Only this time”, with every command listed, and with Deny all beside Approve all.

Keyboard and focus:

9. Once the keyboard has moved the focus into a question: Y allows, N denies, 1 to 4 pick the scope. J moves to the next question that waits and K to the previous one. Show each letter in its button, and only while it works. Keys that answer from anywhere carry a modifier and stand in the button’s tooltip; they answer one question, in view, that has been on screen for 0.7 seconds, and are dimmed until they do.
10. A question never takes the focus from the composer or another field when it arrives. The queue’s count shows it waits; J or the count’s button goes to it.
11. Esc never decides. A question is not dismissed: it waits for a decision or for the run to stop.

After the decision:

12. Replace the buttons with one line that says what was decided and for how far: “Allowed for this session”, “Allowed in this project, and saved `Bash(pnpm test *)`”.
13. A question never times out into Allowed. If the run stops first, say the call was not decided.
14. List every saved rule in one place, with its effect, its pattern and where it is saved. Removing a rule applies from the next call, and offers Undo in a toast.
15. A mode (Allow edits, plan mode) changes which calls ask, never what a deny rule blocks.

### Copy

| Moment | en | zh |
|---|---|---|
| Question | Run this command? | 允许运行这条命令？ |
| Question about a file | Edit `{file}`? | 允许修改 `{file}`？ |
| Outside the workspace | This path is outside the workspace | 这个路径在工作区之外 |
| Allow button, scope shown | Allow | 允许 |
| Allow button, no scope choice | Allow once | 仅本次允许 |
| Narrowest scope | Only this time | 仅本次允许 |
| Session scope | For this session | 本会话内允许 |
| Project scope | Always, in this project | 在本项目中始终允许 |
| Every project | Always, in every project | 在所有项目中始终允许 |
| What a scope saves | Saves `{rule}`, which matches: | 将 `{rule}` 保存为规则，匹配： |
| Decisions | Deny / Allow | 拒绝 / 允许 |
| Allowed, once | Allowed only this time | 已允许（仅本次） |
| Allowed | Allowed for this session | 已在本会话内允许 |
| Allowed by a rule | Allowed by `{rule}` | 已按 `{rule}` 允许 |
| Blocked by a rule | Blocked by `{rule}`. You weren’t asked. | 已被 `{rule}` 拦截，没有询问你。 |
| Denied | Denied. The agent was told not to run it. | 已拒绝，Agent 已被告知不要运行。 |
| Not decided | Not decided. The run stopped. | 未作决定，运行已停止。 |
| Queue | `{count}` waiting for approval | `{count}` 项等待审批 |
| Rule removed | Removed `{rule}` · Undo | 已移除 `{rule}` · 撤销 |
