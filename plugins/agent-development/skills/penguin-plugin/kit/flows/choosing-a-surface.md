# Surfaces

Open things where they cover the least of the page.

## Guidelines

- Show more detail right under the thing it explains.
- Put a few controls that apply at once in a popover, not a dialog.
- Use a sheet for a side task that needs the page in view, like editing one row.
- Confirm a destructive action in an alert dialog that says what is lost.
- List a page’s records in an `ItemGroup` with separators, straight on the page. Keep `InsetGroup` for settings and for a few facts about one thing, and `Item` with `variant="outline"` for a short list between other things.

## Do and don’t

**Do**

The error stays in view while the log is open.
**Don’t**

The error is dimmed behind the log that explains it.
**Do**

The filter applies at once, and the list stays in view.
**Don’t**

A dialog hides the list the filter is for.
**Do**

The list stays legible beside the row being edited.
**Don’t**

The dialog hides the row being edited.
**Do**

The person knows 48 messages go with it.
**Don’t**

The popover doesn’t say 48 messages will be lost.

## Related

- [Popover](../popover.md)
- [Sheet](../sheet.md)
- [Alert dialog](../alert-dialog.md)
- [Collapsible](../collapsible.md)
- [Notifications](../flows/notification-hierarchy.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Every time a flow needs more room than the spot it starts from, it has to open somewhere: in place, in a popover tied to its trigger, in a sheet beside the page, in a dialog over it, or on a page of its own. Each step up that list hides more of the page and asks more of the person. Pick the least disruptive surface that can hold the content without losing anything, using the rules below in order.

**Use when**

- A button, a row or a link needs to show more than fits where it is.
- You are deciding between two surfaces, such as a popover or a sheet, or a dialog or a page.

**Don’t use when**

- The system has something to tell the person (a result, a failure, a warning): use [Notification hierarchy](../flows/notification-hierarchy.md).
- You only need to shorten long text: use [Clamped Text](../clamped-text.md) or truncate with a tooltip.

### Components used

- [Collapsible](../collapsible.md) and [Accordion](../accordion.md): inline, more detail in place.
- [Tooltip](../tooltip.md): a label for an icon-only control. Never interactive.
- [Popover](../popover.md) and [Dropdown Menu](../dropdown-menu.md): a few controls, or a list of commands, tied to one trigger.
- [Sheet](../sheet.md), or [Drawer](../drawer.md) on a phone: a related task beside the page.
- [Dialog](../dialog.md): a short task that must finish before the page continues.
- [Alert Dialog](../alert-dialog.md): a decision, usually a destructive one.

### States

Each surface, from least to most disruptive.

| Surface | Page behind it | Closes on | Focus on open | Focus on close |
|---|---|---|---|---|
| Inline | Stays in use | The same toggle | Stays on the toggle | Stays on the toggle |
| Popover | Stays visible; a click outside closes the popover | Esc, a click outside, the trigger | The first control | The trigger |
| Sheet | Visible but blocked, under a scrim | Esc, the close button, a footer action | The first control outside the footer | The trigger |
| Dialog | Blocked, under a scrim | Esc, the close button, a footer action | The first control outside the footer | The trigger |
| Alert dialog | Blocked, under a scrim | Only a footer action, or Esc for Cancel | Cancel | The trigger |
| Page | Replaced | Back | The page heading | The link, on return |

### Behaviour rules

Choose the surface with rules 1 to 6. The first rule that matches wins.

1. If it only names an icon-only control or shows a truncated value in full, use a **tooltip**. Nothing in a tooltip is clickable.
2. If the person must decide before anything else continues, or the action destroys data, use an **alert dialog**. If they must give input to finish a task they started, and that takes a few fields, use a **dialog**.
3. If it is more detail about something already on screen, and reading it in place keeps the context, show it **inline**: a collapsible, an accordion item or clamped text.
4. If it is a few controls tied to one trigger, each applied as soon as it changes, and closing the surface loses nothing, use a **popover**. If it is a list of commands, use a **dropdown menu**.
5. If it is a related task with several fields and a Save button, or detail to inspect while the page stays in view, use a **sheet**.
6. Otherwise use a **page**: the content needs its own URL, its own Back, more than about one screen of scrolling, a table, or another surface opened from it.

Rules for every surface:

7. A surface opens only when the person acts. Nothing pops up on a timer or on page load; what the system says goes through [Notification hierarchy](../flows/notification-hierarchy.md).
8. If closing would lose input, it is not a popover. Use a sheet or a dialog with an explicit Save, and ask before discarding changes.
9. Never open a modal from a modal. The one exception is an alert dialog that confirms a destructive action started inside a sheet or a dialog.
10. On open, focus goes to the first control, never to a footer action, so Enter does not confirm at once. On close, focus returns to the trigger.
11. Esc closes the top surface only. An alert dialog treats Esc as Cancel.
12. Only one popover or menu is open at a time; opening another closes the first.
13. Below 640px, a popover with more than one field becomes a drawer, and a sheet takes the full width.
14. If a dialog’s body scrolls by more than about one screen, it should be a sheet or a page.
15. A dialog is one surface: no band and no rule at its footer. Its buttons stand on one line, or all of them stack with the primary one on top. Content that scrolls is cut at a hairline, never faded.

### Copy

| Moment | en | zh |
|---|---|---|
| Destructive alert dialog title | Delete `{name}`? | 删除`{name}`？ |
| Its description says what is lost | Its 48 messages and 3 checkpoints will be deleted. This can’t be undone. | 它的 48 条消息和 3 个检查点都会被删除，无法恢复。 |
| Its confirming action repeats the verb | Delete | 删除 |
| Dismissing without acting | Cancel | 取消 |
| Saving a sheet or dialog | Save | 保存 |
| Asking before discarding | Discard unsaved changes? | 放弃未保存的更改？ |
| Inline toggle, closed and open | Show the log / Hide the log | 显示日志 / 隐藏日志 |
