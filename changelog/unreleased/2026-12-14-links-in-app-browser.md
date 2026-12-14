# Desktop app: a click on a web link in a conversation opens it in the built-in browser

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `browser-automation`, `web`, `session`, `cli`
- **PR:** [#2211](https://github.com/Prism-Shadow/penguin-harness/pull/2211)

[中文版](2026-12-14-links-in-app-browser.zh.md)

In the desktop app, a plain click on a web link in a conversation (replies, reasoning, compaction summaries) now opens it in a new tab of the built-in browser: the Browser panel comes up in that conversation's dock and the conversation stays where it is, so you read the page and click back into the conversation. Before, every such click went to the system browser.

- **Setting:** **Open links in** on the browser-automation plugin's settings page — **In-app browser** (the default) or **Default browser**. It takes effect on the click and follows the account (`ui_prefs.browserLinks`, written only through the new `PUT /api/builtin-browser/links`; `GET /api/builtin-browser/status` reports it as `links`). The row appears only in the desktop app while agents use the built-in browser.
- **Always the system browser:** a Ctrl- or ⌘-click or a middle click; any click while agents use your own Chrome or the browser plugin is not running; and every link in a browser window, where links keep opening in a new tab. **Open in system browser** stays in the link's right-click menu and in the browser's overflow menu.
- **Your page, not the agent's:** a tab opened from a conversation link (a click, or the menu's **Open in built-in browser**) is marked as the user's page (`userPage` on the tab). It is shown in the panel like any tab, but an agent's command that names no tab keeps to the agent's own tab, and opens a new one rather than land in yours. It is outside the agent's turn, so while the agent drives another tab you can read and use yours without taking control. `penguin browser tabs` and the other tab lists mark it `[user]`. Once an agent acts on it or switches to it by its id, it is an ordinary tab.
- **For plugins:** `ChatModule.linkActions` contributions may add `open(href)`, which is offered a plain click on a web link in the stream and answers true when it opened the link.
