# Web links in tool output, notice lines and your own messages are clickable

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `ui`, `session`
- **PR:** [#2229](https://github.com/Prism-Shadow/penguin-harness/pull/2229)

[中文版](2026-12-14-clickable-links-tool-output.zh.md)

Web addresses in a conversation's plain text are now links: a tool call's output, the expanded body of a background task's completion card and of a harness-injected card, notice lines such as the stop marker 「[已中断]：原因」, whose cause often carries a provider's or a hook's URL, and the messages you send. Before, only the Markdown of replies, reasoning and summaries had links.

- **Same rule as replies:** an address is found exactly where a reply's bare URL would be: ASCII URL characters only, so it ends at Chinese text or full-width punctuation; a sentence's trailing punctuation stays out; a `)` the URL opened stays in. Only `http://`, `https://` and `www.` addresses count, never a path or an email address.
- **Your own messages:** the web addresses in a message you sent, and in a steering message you sent while the agent worked, are links. What was sent, stored and copied is the same text, and a Session id in the message still opens that conversation.
- **Settled output only:** a tool's output gets its links once it has finished arriving and fading in. While it streams it stays plain text.
- **Same clicks:** a plain click, a Ctrl- or ⌘-click and the right-click menu behave as on a reply's link, including the desktop app's **Open links in** setting.
- **Look:** the links take the theme's link colour and underline. Nothing else in the output changes.
- **For UI package users:** `LinkedText` renders plain text with its web addresses as links, and takes their behaviour from the nearest `ProseLinksProvider` (read through the new `useProseLinkResolver`). Its optional `plain` draws the runs between the addresses, for a caller that marks something else in them. `StreamText` in its `plain` format and the `notice` `MessageBubble` use it.
