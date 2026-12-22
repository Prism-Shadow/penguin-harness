# The message box rests as an even, low bar, and everything over it is one kind of capsule

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `kit`, `library/session`, `library/agent`

[中文版](2026-12-22-composer-low-bar-capsules.zh.md)

The controls in the low bar now stand evenly on every side, and in the open box they keep the same distance from its corners. Everything over the box floats as the same rounded capsule, and each one leads to what it names. Opening and folding moves the box alone, so the conversation behind it no longer shifts.

## Details

- In a conversation, the Agent's capsule opens the Agent's page. The folder's capsule opens and closes the Files panel, so the separate "Files" button is gone.
- "This machine" is no longer shown over the box. Another machine is named, with its state in words ("Reconnecting", "Unreachable") instead of a colored dot.
- A temporary folder reads "Temporary workspace" instead of its generated name, and the context gauge says "Context".
- On the home page, "Files" appears once a folder is picked. The machine picker appears when the Project has another machine; the workspace picker lists machines too.
- On a narrow window or a phone nothing overlaps: the Agent shows its picture alone, a folder's name is shortened but stays readable, and the row scrolls sideways when it runs out of room.
- The permission shield and the context warning are darker on a light background.
- Attached files stand evenly in the box, a draft of three lines or more is no longer cut short, and a custom background no longer shows square corners behind the box.

### For kit users

- `PromptInputDock` holds the composer at the foot of a page that scrolls, with `data-prompt-input-room` on the column around both.
- `PromptInputPills` draws a plain `span` as a capsule too. `ContextTrigger` takes a `label`.
