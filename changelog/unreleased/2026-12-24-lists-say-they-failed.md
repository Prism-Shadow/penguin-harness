# A list that couldn't be loaded says so

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `session`, `agent`, `project`, `workspace`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2478](https://github.com/Prism-Shadow/penguin-harness/pull/2478)

[中文版](2026-12-24-lists-say-they-failed.zh.md)

When the server couldn't answer for the list of Projects, the app stayed grey for good, even after the server was back. When it couldn't answer for the Agents, the sidebar said “No chats yet” though there were some, and a chat whose messages couldn't be read stayed grey without a word. Each now says what couldn't be loaded, in its own place and with a Retry button, once the wait has lasted about two seconds. The app keeps asking by itself, so the message goes and the page you asked for opens as soon as the server answers. Lists already on screen stay there when a later read fails.
