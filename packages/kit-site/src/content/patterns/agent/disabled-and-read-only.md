## Summary

A control the person can’t use right now is disabled, and the reason sits beside it, with what makes it available. A control the person can never use is hidden. A value that can’t be changed is not a dimmed field: it is shown as text, at full contrast, selectable, with Copy. Status text is information, so it is never dimmed.

**Use when**

- A control depends on something the person can change: a run that must stop first, a field that must be filled, a plan that must be upgraded.
- A value is shown that the person can read but not edit: an ID, a path, a value set by an admin or by the system.

**Don’t use when**

- The submit button of a form is missing input: keep it enabled ([Forms](/patterns/forms), rule 9).
- An action is waiting for the person’s approval: see [Tool approval](/patterns/tool-approval).

## Components used

- [Button](/docs/components/button), [Select](/docs/components/select), [Input](/docs/components/input) and the other controls with `disabled`.
- [Field](/docs/components/field): `FieldDescription` for the reason under a disabled control; `data-disabled` on the Field dims its label with it.
- [Copy button](/docs/components/copy-button): beside a read-only value.
- [Truncate](/docs/components/truncate): a long read-only path or ID, cut in the middle.
- [Tooltip](/docs/components/tooltip): the reason for an icon-only control that has no room for a line.

## States

| Case | How it looks | Read by a screen reader | Reason |
|---|---|---|---|
| Available | Normal | Yes | — |
| Disabled until one change | 50% opacity, no hover | Yes, as unavailable, with the reason linked by `aria-describedby` | A line beside it |
| Never available to this person | Not rendered | No | — |
| Read-only value | Text at full contrast, selectable, with Copy | Yes | Only when it is not obvious (“Set by your admin”) |
| Busy while an action runs | The control’s own spinner | Yes | The -ing label |

## Behaviour rules

1. If the person can never use a control (no permission, not in this plan, not on this platform), don’t render it. The first match wins: never → hide; after one change → disable; otherwise → enable.
2. If one change makes it available, disable it, and put the reason beside it, saying what makes it available: “Stop the run to change the model”. Link the reason to the control with `aria-describedby`.
3. An icon-only control with no room for a line gives the reason in its tooltip: “Upload image · Not available for this model”. Keep it focusable (`focusableWhenDisabled`) so the tooltip can be reached by keyboard.
4. Don’t disable a form’s submit button for missing or invalid input; let it submit and show the errors.
5. Show a value that can’t be changed as text, at full contrast, not as a disabled input. Keep it selectable and offer a `CopyButton` beside it.
6. Use the code face for an ID, a path or a key, and cut a long one in the middle with `Truncate position="middle"` so its end stays.
7. Say why a value is read-only only when it is not obvious: “Set by your admin”, “Comes from `penguin.config.ts`”.
8. A whole page in a read-only mode (an archived session, a viewer’s access) gets one banner that says so, and its controls are hidden, not disabled one by one.
9. Never dim status text or a status badge: status is information, not a control (DESIGN.md §Focus and state).
10. Disabled is 50% opacity with no hover and no pointer events. Don’t invent another look for it.

## Copy

| Moment | en | zh |
|---|---|---|
| Must stop first | Stop the run to change the model. | 停止运行后才能更换模型。 |
| Needs a plan | Available on the Team plan. · Compare plans | 团队套餐可用。 · 比较套餐 |
| Needs another field | Choose a machine first. | 请先选择机器。 |
| Set by someone else | Set by your admin | 由管理员设置 |
| Read-only page | This session is archived. Restore it to continue. · Restore | 这个会话已归档，恢复后才能继续。 · 恢复 |
| Copy | Copy session ID | 复制会话 ID |

## References

- Carbon Design System, [Disabled states](https://carbondesignsystem.com/patterns/disabled-states/) and [Read-only states](https://carbondesignsystem.com/patterns/read-only-states-pattern/): disabled vs read-only vs hidden, and why a value people must read is never disabled.
- GitHub Primer, [Forms](https://primer.style/product/ui-patterns/forms/): avoid disabling the submit button.
- WCAG 2.2, [Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html): disabled controls are exempt from contrast, which is why a value to be read must not be disabled.
