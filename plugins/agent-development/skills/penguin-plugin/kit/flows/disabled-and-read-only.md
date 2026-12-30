# Disabled and read-only

Say why a control is off, and show what can’t change as text.

1. Disabled control
2. What makes it available
3. Read-only value, as text
4. Copy

## Guidelines

- Hide what the person can never use; disable what one change makes available.
- Beside a disabled control, say what makes it available.
- Show a value that can’t be changed as text, not as a dimmed field.
- Keep a read-only value selectable, and offer Copy.

## Do and don’t

**Do**

The line under it says how to change the model.
**Don’t**

The control is grey and nothing says why, so the person has to ask.
**Do**

The ID reads at full contrast.
**Don’t**

A dimmed field is hard to read.
**Do**

The menu lists only what this person can do.
**Don’t**

Three items this person can never use crowd the menu.

## Related

- [Button](../button.md)
- [Field](../field.md)
- [Copy button](../copy-button.md)
- [Truncate](../truncate.md)
- [Forms](../flows/forms.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A control the person can’t use right now is disabled, and the reason sits beside it, with what makes it available. A control the person can never use is hidden. A value that can’t be changed is not a dimmed field: it is shown as text, at full contrast, selectable, with Copy. Status text is information, so it is never dimmed.

**Use when**

- A control depends on something the person can change: a run that must stop first, a field that must be filled, a plan that must be upgraded.
- A value is shown that the person can read but not edit: an ID, a path, a value set by an admin or by the system.

**Don’t use when**

- The submit button of a form is missing input: keep it enabled ([Forms](../flows/forms.md), rule 9).
- An action is waiting for the person’s approval: see [Tool approval](../flows/tool-approval.md).

### Components used

- [Button](../button.md), [Select](../select.md), [Input](../input.md) and the other controls with `disabled`.
- [Field](../field.md): `FieldDescription` for the reason under a disabled control; `data-disabled` on the Field dims its label with it.
- [Copy button](../copy-button.md): beside a read-only value.
- [Truncate](../truncate.md): a long read-only path or ID, cut in the middle.
- [Tooltip](../tooltip.md): the reason for an icon-only control that has no room for a line.

### States

| Case | How it looks | Read by a screen reader | Reason |
|---|---|---|---|
| Available | Normal | Yes | — |
| Disabled until one change | 50% opacity, no hover | Yes, as unavailable, with the reason linked by `aria-describedby` | A line beside it |
| Never available to this person | Not rendered | No | — |
| Read-only value | Text at full contrast, selectable, with Copy | Yes | Only when it is not obvious (“Set by your admin”) |
| Busy while an action runs | The control’s own spinner | Yes | The -ing label |

### Behaviour rules

1. If the person can never use a control (no permission, not in this plan, not on this platform), don’t render it. The first match wins: never → hide; after one change → disable; otherwise → enable.
2. If one change makes it available, disable it, and put the reason beside it, saying what makes it available: “Stop the run to change the model”. Link the reason to the control with `aria-describedby`.
3. An icon-only control with no room for a line gives the reason in its tooltip: “Upload image · Not available for this model”. Keep it focusable (`focusableWhenDisabled`) so the tooltip can be reached by keyboard.
4. Don’t disable a form’s submit button for missing or invalid input; let it submit and show the errors.
5. Show a value that can’t be changed as text, at full contrast, not as a disabled input. Keep it selectable and offer a `CopyButton` beside it.
6. Use the code face for an ID, a path or a key, and cut a long one in the middle with `Truncate position="middle"` so its end stays.
7. Say why a value is read-only only when it is not obvious: “Set by your admin”, “Comes from `penguin.config.ts`”.
8. A whole page in a read-only mode (an archived session, a viewer’s access) gets one banner that says so, and its controls are hidden, not disabled one by one.
9. Never dim a status: status is information, not a control (DESIGN.md §Focus and state).
10. Disabled is 50% opacity with no hover and no pointer events. Don’t invent another look for it.

### Copy

| Moment | en | zh |
|---|---|---|
| Must stop first | Stop the run to change the model. | 停止运行后才能更换模型。 |
| Needs a plan | Available on the Team plan. · Compare plans | 团队套餐可用。 · 比较套餐 |
| Needs another field | Choose a machine first. | 请先选择机器。 |
| Set by someone else | Set by your admin | 由管理员设置 |
| Read-only page | This session is archived. Restore it to continue. · Restore | 这个会话已归档，恢复后才能继续。 · 恢复 |
| Copy | Copy session ID | 复制会话 ID |
