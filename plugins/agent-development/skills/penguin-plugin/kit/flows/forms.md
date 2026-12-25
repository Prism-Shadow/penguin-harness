# Forms

Check on submit, and put each error under its field with the fix.

1. Hint with the rule
2. Error with the fix
3. Optional, marked
4. Submit, always enabled

## Guidelines

- Put a field’s rule in a hint the person sees before typing.
- Mark the optional fields, not the required ones.
- Check the whole form on submit, not while the person types.
- Under the field, say what is wrong and how to fix it.
- Keep the submit button enabled, so pressing it shows what is missing.

## Do and don’t

**Do**

The error gives the range to type.
**Don’t**

The error says it is wrong, not what is right.
**Do**

Pressing Connect machine says what is missing.
**Don’t**

Connect machine is greyed out, and nothing says why.
**Do**

The rule stays above the field while typing.
**Don’t**

The rule was only a placeholder; it went at the first key, and the person typed a name the field rejects.

## Related

- [Field](../field.md)
- [Input](../input.md)
- [Button](../button.md)
- [Notifications](../flows/notification-hierarchy.md)
- [Disabled and read-only](../flows/disabled-and-read-only.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A form asks for a few facts and checks them once, when the person submits. Before that it only helps: each field says its rule in a hint, and optional fields are marked. After a failed submit, each wrong field says what is wrong and how to fix it, focus moves to the first one, and every field is checked again as it changes. Nothing the person typed is lost.

**Use when**

- The person enters values that are checked before they are saved: a provider, a machine, an agent’s settings.

**Don’t use when**

- A setting applies as soon as it changes (a switch, a select in Settings): there is nothing to submit. Save it at once and show the result.
- The thing to show is a state of the whole page, not of a field: see [Notifications](../flows/notification-hierarchy.md).

### Components used

- [Field](../field.md): `FieldLabel` (with `optional` on an optional field), `FieldDescription` for the hint, `FieldError` under the control.
- [Input](../input.md), [Textarea](../textarea.md), [Select](../select.md) and the other form controls, each with `aria-invalid` when wrong.
- [Alert](../alert.md): the summary at the top when more than three fields are wrong.
- [Button](../button.md): the submit button, never disabled for missing input.

### States

| State | What shows | Focus |
|---|---|---|
| Untouched | Labels, hints, optional marks; no errors | Where the person puts it |
| Typing before the first submit | Nothing is checked | Unchanged |
| Submitted with errors | An error under each wrong field; with more than three, an alert at the top that lists them as links | The first wrong field (or the alert, when there is one) |
| Correcting | A field’s error clears as soon as its value is valid, and updates if it is still wrong | Unchanged |
| Submitting | The submit button shows a spinner and its verb in the -ing form; fields stay readable | Unchanged |
| Server rejected it | The error goes under the field the server names; an error with no field goes in an alert above the buttons | That field, or the alert |
| Saved | The form closes, or a quiet status says it was saved | The next sensible place |

### Behaviour rules

1. Put a field’s rule (format, range, unit, whether it can change later) in a `FieldDescription` above or under the control, visible before the person types. Never only in a placeholder: it reads like a value and disappears on the first key. Only what an empty field does goes there, because it matters only while the field is empty.
2. Mark the optional fields with “(optional)” after the label: `<FieldLabel optional>`. Mark nothing as required. If most fields are optional, ask whether they belong in the form at all.
3. Don’t check a field while the person is still typing in it for the first time, and don’t check on blur. Check the whole form on submit.
4. After the first submit, recheck a field on every change, so its error goes away as soon as it is fixed.
5. An error says what is wrong and how to fix it, in the person’s terms: “Enter a port from 1 to 65535”, not “Invalid value”. It never blames (“You entered…”) and never apologizes.
6. Put the error under its field (`FieldError`), and set `aria-invalid` on the control so its edge turns destructive. The label and the typed value stay ink.
7. With more than three wrong fields, also put an `Alert` at the top of the form that lists each error as a link to its field, and move focus to it.
8. Otherwise move focus to the first wrong field.
9. Keep the submit button enabled. Pressing it is how the person finds out what is missing. A disabled submit gives no reason (see [Disabled and read-only](../flows/disabled-and-read-only.md)).
10. Name the submit button with the verb and the object: “Add provider”, “Connect machine”. Not “Submit” or “OK”.
11. While submitting, keep the fields on screen, show a spinner in the button and change its label to the -ing form (“Adding…”). Don’t block the form with an overlay.
12. Never clear what the person typed after an error, including a server error. A password or a key may be cleared only if the server says it was wrong.

### Copy

| Moment | en | zh |
|---|---|---|
| Optional mark | (optional) | （可选） |
| Hint with a rule | 2–64 lowercase letters, digits or dashes. Can’t be changed later. | 2–64 位小写字母、数字或连字符，创建后不可修改。 |
| Missing value | Enter a name for the machine. | 请填写机器名称。 |
| Out of range | Enter a port from 1 to 65535. | 请输入 1 到 65535 之间的端口。 |
| Wrong format | This key is missing `sk-` at the start. Copy the whole key from the OpenRouter console. | 密钥开头缺少 `sk-`。请从 OpenRouter 控制台复制完整的密钥。 |
| Summary alert title | Fix 4 fields to add the provider | 改好 4 个字段后才能添加 Provider |
| Submitting | Adding… | 正在添加… |
