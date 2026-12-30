# Agents look at the app they built before they say it is done

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `agent-development`, `software-development`

[中文版](2026-12-24-look-at-the-drawn-page.zh.md)

When an Agent builds an app for you, it now runs one command that draws the app as you will see it and names what is wrong: a button whose words vanish under the pointer, a list that runs off a phone's screen, text too pale to read. The Agent repairs these before it hands the app over.

## Details

- `look.mjs` in the penguin-plugin Skill draws the page wide, narrow and low, in light and dark, under the pointer and with Tab, and types into its fields. It prints one line per problem: where, how much, and what to do instead. A look takes about half a minute.
- It uses a Chrome, Edge or Chromium that is already installed and installs nothing. Without one, or in a sandbox that closes the network, it says so, and the Agent tells you that nobody has seen the page drawn yet.
- With `--do <file.js>` it fills the page with records first, with `--dialog <file.js>` it opens the app's main form and looks at that too, and with `--url <address>` it looks at a page outside PenguinHarness.
- When the server refuses what the `--do` script sends, it says so with the status and the address. A page left without its records doesn't pass for a sound one.
- It prints the error that the page itself throws, also one that comes only after something was pressed.
- It types into the page's text fields and names the one that empties the whole page. This happens in a separate copy of the page that can't save anything and is thrown away. If there are too many fields to try, it says how many it left out.
- It names a field that changes or cuts what you typed without saying so, a number torn from its unit at a line's end, and bars in one list that can't be compared because their full lengths differ.
- It finds a total that is out of sight until you scroll a table sideways, a word that runs out of its card, lines that a low box cuts off, and texts that lie over each other.
- Beside parts of the kit it names a table that the page draws itself.
- With `--pictures <folder>` it saves four small pictures in the same run: wide, phone, dark and the form. The guide asks an Agent to look twice, not until nothing is left, since every round of looking costs tokens.
- The guides for apps and web pages point to this command and no longer ask Agents to write their own browser scripts for it.
