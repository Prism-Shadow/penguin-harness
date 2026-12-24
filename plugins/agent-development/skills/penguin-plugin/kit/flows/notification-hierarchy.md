# Notifications

Interrupt only as much as the message is worth.

1. Banner
2. Callout
3. Inline error
4. Toast with Undo

## Guidelines

- Put a state that lasts, like being offline, in a banner until it clears.
- Put a fact that holds for the whole page in a callout.
- Show a field’s error under the field, with how to fix it.
- Use a toast for an action that finished out of view or can be undone.
- Never stop the page with a dialog to say something worked.

## Do and don’t

**Do**

The banner stays until the connection is back.
**Don’t**

The toast closes, and the person is still offline.
**Do**

The person fixes the key without looking elsewhere.
**Don’t**

The toast names no field and gives no fix.
**Do**

The toast says what was archived and offers Undo.
**Don’t**

A dialog stops the page to say nothing new.

## Related

- [Alert](../alert.md)
- [Toast](../toast.md)
- [Field](../field.md)
- [Alert dialog](../alert-dialog.md)
- [Surfaces](../flows/choosing-a-surface.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A message costs attention. The more it interrupts, the more it has to be worth, so match the surface to how much the person needs to know and how soon. From least to most disruptive: say nothing and let the result show; an inline message beside the thing it is about; a callout that is part of the page; a toast that comes and goes; a banner that stays until a condition clears; a dialog that stops everything until the person answers. Pick with the rules below, in order: the first one that matches decides.

**Use when**

- An action finished, failed or can be undone, and the person may not see it.
- The product, a connection or a provider is in a state the person should know about.
- A page needs a standing note, like a limit or a requirement.

**Don’t use when**

- A tool call waits for the person’s approval: that is a decision in the transcript, not a notification. See [Tool approval](../flows/tool-approval.md).
- You want a field’s error: [Field](../field.md) shows it under the field. Rule 2 says when.

### Components used

- [Field](../field.md): `FieldError` under the field that is wrong.
- [Alert](../alert.md): an inline message beside the thing it is about, or, with the default variant, a callout.
- [Alert](../alert.md) as `AlertBanner`: a banner across the top of the area it affects.
- [Toast](../toast.md): `toast()`, `toast.success()`, `toast.error()` and their action.
- [Alert Dialog](../alert-dialog.md): the one message that blocks the page.

### States

The types, from least to most disruptive, and how long each stays.

| Type | Raised by | Stays until | Close button | Actions |
|---|---|---|---|---|
| Nothing (announced only) | An action whose result is already visible | Not shown; read out once by a `role="status"` region | None | None |
| Inline | A check on one part of the page | The problem is fixed | None | At most one, small |
| Callout | The page itself | Always there | None | At most a link |
| Toast | An action that finished out of view, or a background event | 5 s; 10 s with Undo; until closed for an error or any other action | Yes | One, two words at most |
| Banner | A product, connection or provider state | The state clears | Only if it is purely informational | One |
| Alert dialog | A decision needed before work continues | The person decides | No; Cancel does it | Cancel and one action |

### Behaviour rules

Pick the type with rules 1 to 7. The first rule that matches wins.

1. If the result is already visible where the person is looking (the row is gone, the switch moved), add nothing to the screen. Announce it through a `role="status"` region. If the action can be undone, go to rule 6.
2. If a form field is wrong, show the error under that field when the form is submitted. If the form has more than three errors, also put an alert at its top that lists them.
3. If the person must decide before work continues, or the next step destroys data, use an **alert dialog**.
4. If a state of the product stays true until something changes (offline, a provider down, a quota reached, read-only mode), use a **banner** at the top of the area it affects, under the header.
5. If a problem or a result belongs to one part of the page that stays on screen, use an **inline** alert beside it.
6. If an action finished out of view, can be undone, or a background job ended (an agent run finished while the person was in another session), use a **toast**.
7. If it is guidance that is always true on this page, use a **callout**: an alert with the default variant, no close button and no action.

Rules for every type:

8. Say what happened and what to do next, without apologizing. An action keeps its verb: “Archive” leads to “Archived”.
9. A toast’s title fits one line where it can and never runs past three. It has one action, with a label of two words at most. Detail goes behind the action (Details), not into the toast.
10. A toast closes after 5 seconds, or 10 with Undo (`duration: 10000`). An error toast and a toast with any other action stay until closed (`duration: 0`). Every toast pauses while it is hovered or focused.
11. Never put an error that needs a fix in one field, or a decision, in a toast: it disappears before the person can act on it.
12. Never use a toast for a state that is still true. “You’re offline” is a banner until the connection is back.
13. Show one banner per area at a time. If two apply, show the more severe one.
14. Don’t stack the same message. If it is already showing, update it (pass the toast’s `id`) instead of adding another.
15. Status color goes on the icon only; the text stays ink. An error says “error” in words as well as in red.
16. Never interrupt with a dialog for a success. A success with nothing to do next gets rule 1 or a toast.

### Copy

| Moment | en | zh |
|---|---|---|
| Archived, with undo | Archived `{name}` · Undo | 已归档`{name}` · 撤销 |
| A background run finished | Run finished in `{session}` · Open | `{session}` 的运行已结束 · 打开 |
| Couldn't save | Couldn't save the settings. Check your connection and try again. · Retry | 无法保存设置。请检查网络连接后重试。 · 重试 |
| Offline banner | You're offline. Messages you send now are queued and sent when you reconnect. · Retry now | 你已离线。现在发送的消息会先排队，重新连接后再发出。 · 立即重试 |
| Provider down banner | Anthropic isn’t serving Claude Opus 5.5. Chats that use it are paused. | Anthropic 暂时无法提供 Claude Opus 5.5，使用它的对话已暂停。 |
| Field error | This key was revoked. Create a new one in the OpenRouter console and paste it here. | 这个密钥已被吊销。请在 OpenRouter 控制台新建一个，再粘贴到这里。 |
| Callout | Sessions are kept for 30 days after they are archived. | 会话归档后保留 30 天。 |
