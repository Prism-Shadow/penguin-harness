# A channel's lists stay in the window, and its header keeps still

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`, `organization`

[中文版](2026-12-24-channel-header-lists-and-focus.zh.md)

On a phone-sized window with the largest text, a channel's member list and invite list ran past the right edge. They now fit the window, as every small popup does. When the window gets narrow and the "#" beside the channel's name goes, the name no longer jumps to the left but moves along with the window. If the invite or members button has the keyboard focus as it moves into the channel's menu, the focus goes to the menu's button instead of getting lost.

In a channel with a long name, the grey words in the message box ran under the send button. They now end before it with an ellipsis.

On every page, when a wide button moves from the top bar into the "…" menu, the button that moved there before it stays on the bar if it has room again.
