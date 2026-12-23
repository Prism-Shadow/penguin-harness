# A message sent as the home page loads is no longer lost

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-22-home-enter-waits.zh.md)

Pressing Enter on the home page before the new conversation knew its Agent did nothing: no conversation started, and nothing said why. The message now waits for the Agent and the models, and goes out once.

## Details

- While it waits, Send shows a spinner and is called "Waiting to send", also for screen readers. Pressing Enter again sends nothing more.
- An Agent list or a model list that failed to load is asked for again when a message starts to wait. After 15 seconds the message stays in the box and a notice says what is missing. If the Project has no default model, the notice comes at once.
- Leaving the page while a message waits does not send it. A notice says so and names where the text is: New chat, or the drafts in the sidebar.
- Enter saves the draft at once, so a reload right after it keeps the text.
- A message no longer goes to an Agent that an earlier visit named and the Project no longer has.
