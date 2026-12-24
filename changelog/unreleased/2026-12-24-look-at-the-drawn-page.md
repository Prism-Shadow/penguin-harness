# Agents look at the app they built before they say it is done

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `agent-development`, `software-development`

[中文版](2026-12-24-look-at-the-drawn-page.zh.md)

When an Agent builds an app for you, it now runs one command that draws the app as you will see it and names what is wrong: a button whose words vanish under the pointer, a list that runs off a phone's screen, text too pale to read. The Agent repairs these before it hands the app over.

## Details

- `look.mjs` in the penguin-plugin Skill draws the page wide, narrow and low, in light and dark, under the pointer and with Tab, and types into its fields. It prints one line per problem: where, how much, and what to do instead. A look takes about half a minute.
- It uses a Chrome, Edge or Chromium that is already installed and installs nothing. Without one, or in a sandbox that closes the network, it says so, and the Agent tells you that nobody has seen the page drawn yet.
- With `--do <file.js>` it fills the page with records or opens a dialog first, and with `--url <address>` it looks at a page outside PenguinHarness.
- It names a field that changes or cuts what you typed without saying so.
- The guides for apps and web pages point to this command and no longer ask Agents to write their own browser scripts for it.
