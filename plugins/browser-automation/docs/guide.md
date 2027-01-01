# Browser Automation

## When to use

The user asks for something done on a website (sign in, click through, fill in a form, download from their account), or the task needs their signed-in session. To look something up or read a public page, use `penguin tools search` and `penguin tools fetch` instead.

## How

Read the `browser-automation` Skill, then work in its loop: scan the page, act, check. Every command is `penguin browser …`. Setting up the two browsers it can drive is in [Built-in Browser](../../../guides/builtin-browser.md).

## Limits

- It needs the desktop app's built-in browser, or the user's Chrome with the PenguinHarness Browser extension connected.
- Passwords, one-time codes, payments and CAPTCHAs are the user's. Ask them to take control.
- Never order, pay, send or delete without the user's word in this conversation.

## Extend

Record what you learned about one site as a recipe: a file beside `reference/amazon-orders.md` in your installed copy of the Skill. An update of the plugin replaces that copy, so keep a recipe worth sharing in a Skill of its own.
