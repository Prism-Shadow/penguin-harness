# The keys on a waiting approval work while you type elsewhere

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `kit`

[中文版](2026-12-22-approval-keys.zh.md)

The Allow once and Deny buttons showed Y and N, but the keys answered only after you had clicked into the block. The buttons now show ⌃⌘Y and ⌃⌘N on a Mac, Alt+Y and Alt+N on Windows and Linux, and these answer from anywhere, the message box included; typed words never do. The focus stays where it was. When several approvals wait, the keys answer one of them, the first in view. The keys are dimmed in the buttons until they answer. They answer only what you have seen: the block from its title down, and a long command to its end, for at least 0.7 seconds. Until then a press brings the part you have not seen and decides nothing. For a file, its name and the start of its content are enough. Held down, they answer one approval, however many wait. They work from an app's page beside the conversation, and for an approval that a subagent asks for. Both shortcuts can be changed in Settings > Keyboard.

Y and N on their own answer only after Tab or an arrow key has moved the focus into the block, not after a click or when a dialog gives the focus back. As the keyboard moves into the block, the whole block comes into view, and Enter or Space on its buttons decides only what you have seen, like the other keys. A click decides once the block has stood in one place for 0.7 seconds. Holding Enter on a button no longer sends the message you were writing.
