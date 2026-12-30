# Coming back to the window no longer draws the page again for an unchanged machine list

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-equal-machine-list.zh.md)

Each time the window got the focus back, the machine list was read again and the page drawn again for it, also when it said the same as before. An unchanged list now draws nothing. A machine that is being reconnected is still checked at each attempt, also when several machines are due at different moments.
