# Typing on after the first message reaches the new conversation

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-22-home-type-on.zh.md)

After the first message was sent from the home page, keys typed without a click were lost until the new conversation had loaded, for up to a few seconds. Every key is now in the conversation's composer, in order, with the caret where it was.

## Details

- A word being composed with an input method, as in Chinese, is never cut off: the change of page and of text box waits until it is committed.
- Enter pressed before the conversation has loaded sends nothing, and the text stays. Shift+Enter starts a new line.
- If you click elsewhere or open Search meanwhile, the text still arrives, and the focus stays where you put it.
- If you open another page before the conversation has loaded, you type there. What you wrote for the conversation waits in its composer.
- On a touch screen nothing changes: the on-screen keyboard closes with the page.
