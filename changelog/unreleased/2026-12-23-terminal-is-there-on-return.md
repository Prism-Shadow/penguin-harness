# A terminal is there as you left it when you come back

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/terminal`, `library/session`, `web`

[中文版](2026-12-23-terminal-is-there-on-return.zh.md)

- When you go back to a conversation, its terminal shows its last screen at once, where you had scrolled to. It used to be empty for a moment, and then stood at the end of its output.
- What the shell prints while you are away is there when you return, each line once.
- The panel fits at once if you changed its size in the meantime.
- If a shell ends while you are away, its last screen says so. No new shell starts in its place until you ask for one, also after a server restart.
- What you type while the connection is down is kept and sent once it is back. After a second without a connection, the panel's bar says so.
- If you leave and come back at once, what you type goes to the terminal, not to the message box.
- The app keeps the five terminals you left last. An older one connects again when you open it, as before.
