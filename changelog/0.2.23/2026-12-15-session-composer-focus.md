# Entering a conversation puts the keyboard in its composer again

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2256](https://github.com/Prism-Shadow/penguin-harness/pull/2256)

[中文版](2026-12-15-session-composer-focus.zh.md)

A conversation's composer has the keyboard as soon as the conversation is on screen. This holds after sending the first message from the home composer, after opening a conversation from the sidebar, and after switching back to one that stayed open. Typing goes straight into the composer, after any text already there.

The composer never takes the keyboard from someone using it: not while a dialog or menu is open, not from another field or an embedded page that has focus, and not in the pane beside the one in front. On a phone or tablet whose main input is touch, it does not take focus by itself, so the on-screen keyboard does not cover the conversation until the composer is tapped. The new-conversation composer follows the same rule.
