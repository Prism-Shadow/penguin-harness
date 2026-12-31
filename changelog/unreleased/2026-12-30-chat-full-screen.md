# Chat full screen in the terminal

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `packages/cli`, `library/session`, `packages/docs`
- **PR:** [#2613](https://github.com/Prism-Shadow/penguin-harness/pull/2613)

[中文版](2026-12-30-chat-full-screen.zh.md)

`penguin chat --tui` opens the chat full screen. The message box stays in place while the agent works, tool output unfolds and folds again, and the conversation can be scrolled. Plain `penguin chat` is as before.

## Details

- An approval shows the whole call, with hidden characters spelled out. It is answered as in the plain chat; Enter alone approves only while the whole call is on the screen. A window too low to show the question takes no answer.
- A subagent that works on after its run has ended is asked about too.
- A message that could not be sent comes back into the message box.
- Without a terminal for input and output, the command says so and exits with status 1.
- `@earendil-works/pi-tui` was added to the CLI's dependencies. It is loaded only with `--tui`.
