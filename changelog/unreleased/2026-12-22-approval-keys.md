# The keys on a waiting approval work while you type elsewhere

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `kit`

[中文版](2026-12-22-approval-keys.zh.md)

The Allow once and Deny buttons showed Y and N, but the keys answered only after you had clicked into the block. The buttons now show ⌃⌘Y and ⌃⌘N on a Mac, Alt+Y and Alt+N on Windows and Linux, and these answer from anywhere, the message box included; typed words never do. The focus stays where it was. When several approvals wait, the keys answer one of them, the first in view, and only its buttons show them. A block that has just appeared takes no key for its first half second, and one out of view is brought into view instead of being answered. Both shortcuts can be changed in Settings > Keyboard.
