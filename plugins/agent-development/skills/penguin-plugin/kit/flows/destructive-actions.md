# Destructive actions

Offer Undo when you can, and confirm first only when you can’t.

## Guidelines

- If the action can be undone, do it at once and offer Undo.
- If it can’t, confirm in an alert dialog that counts what will be lost.
- Ask the person to type the name only when much is lost at once.
- Name the button with the verb and the object, never Yes or OK.

## Do and don’t

**Do**

Archived at once, with Undo.
**Don’t**

A dialog asks first, though Archive could be undone.
**Do**

The dialog counts what will be lost, and the button names it.
**Don’t**

“Are you sure?” says nothing about what is lost.
**Do**

Four chats go at once, so the name is typed.
**Don’t**

Even one untitled draft asks for its name to be typed.

## Related

- [Alert dialog](../alert-dialog.md)
- [Toast](../toast.md)
- [Notifications](../flows/notification-hierarchy.md)
- [Surfaces](../flows/choosing-a-surface.md)
- [Tool approval](../flows/tool-approval.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Before asking “Are you sure?”, ask whether the action can be undone. If it can, do it at once and offer Undo: a confirmation would slow down every use for a mistake that Undo already fixes. If it can’t, confirm once in an alert dialog that counts what will be lost and names the action on its button. Only when a great deal is lost at once (a workspace, every chat of a project) ask the person to type its name.

**Use when**

- The person deletes, removes, resets, revokes or overwrites something.

**Don’t use when**

- An agent asks to run something: that is a decision in the transcript, see [Tool approval](../flows/tool-approval.md).
- Leaving a form with unsaved changes: that is a dialog about the changes, not about deleting.

### Components used

- [Toast](../toast.md) with an Undo action: an action that can be undone.
- [Alert dialog](../alert-dialog.md): `AlertDialogTitle`, `AlertDialogDescription`, `AlertDialogCancel`, `AlertDialogAction variant="destructive"`.
- [Field](../field.md) and [Input](../input.md): the name to type, inside the alert dialog.
- [Button](../button.md) with `variant="destructive"`: the trigger, when it is the main action of its view.

### States

| The action | Ask first | Afterwards |
|---|---|---|
| Can be undone (archive, remove from a list, move to trash) | No | A toast with Undo for 10 s; the item can also be restored where it went |
| Can’t be undone, one item | An alert dialog that counts what is lost | A quiet toast if the result is out of view |
| Can’t be undone, much at once (a workspace, a project, more than 10 items, anything shared with others) | An alert dialog and the name typed | A toast; for a shared thing, the others are told |

### Behaviour rules

1. If the action can be undone, do it at once and show a toast with Undo (`duration: 10000`). Don’t ask first. The first match wins: can be undone → toast; can’t, much at once → type to confirm; can’t → alert dialog.
2. Prefer making an action undoable (archive, a trash kept 30 days) over confirming it.
3. If it can’t be undone, confirm in an `AlertDialog`. Its title is a question with the verb and the name, such as Delete “Draft release notes for 0.3”? Its description counts what is lost (“Its 48 messages and 3 checkpoints will be deleted”) and ends with “This can’t be undone.”
4. Name the confirm button with the verb and the object (“Delete chat”), give it `variant="destructive"`, and put Cancel before it. Never Yes, No or OK.
5. Never open the dialog with focus on the destructive button, so Enter right after opening doesn’t delete. With a name to type, focus the field; otherwise focus the dialog itself (DESIGN.md §Focus and state). Escape and Cancel close it without acting.
6. Ask the person to type the name only when much is lost at once: a workspace, a project, more than 10 items, or something other people use. Show the name to type in the code face in the label, and enable the destructive button only when it matches.
7. Don’t ask for the name for a single ordinary item: it teaches people to type without reading.
8. A bulk action says the count in its title (“Delete `{count}` chats?”), not only in the description.
9. After the action, put focus on the next item in the list, or on the list if it is empty.
10. Never confirm an action twice, and never confirm after the fact (“Deleted. Are you sure?”).

### Copy

| Moment | en | zh |
|---|---|---|
| Undoable | Archived “`{name}`” · Undo | 已归档「`{name}`」 · 撤销 |
| Confirm title | Delete “`{name}`”? | 删除「`{name}`」？ |
| Confirm description | Its 48 messages and 3 checkpoints will be deleted. This can’t be undone. | 它的 48 条消息和 3 个检查点都会被删除，无法恢复。 |
| Confirm button | Delete chat | 删除对话 |
| Bulk title | Delete `{count}` chats? | 删除 `{count}` 个对话？ |
| Type to confirm | Type `{name}` to confirm | 输入 `{name}` 以确认 |
| Project description | Its 4 chats, their messages and every checkpoint will be deleted. | 其中的 4 个对话、它们的消息和所有检查点都会被删除。 |
