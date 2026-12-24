# A page that couldn't be loaded says so

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `observability`, `machine`, `agent`, `project`, `organization`

[中文版](2026-12-24-pages-say-they-failed.zh.md)

When the server couldn't answer for the Cost Center, the machines, dictation's settings or a company's ticket board, the page kept its grey placeholders for good, beside an error or without one. An Agent's tabs showed the error without a way to try again, an unreadable group of memories was called empty, and a calendar that couldn't be read looked like one with nothing planned. Each of these now says what couldn't be loaded, in its own place and with a Retry button that keeps the keyboard's focus, and nothing beside it stays grey. The app also asks again by itself and shows the content as soon as the server answers. A calendar that can't be read no longer says that an employee has no events, and a scheduled task you switched shows its new state even when the list can't be read again. The ticket board and the calendar no longer disappear when only the list of employees can't be read. The machines page tells whoever is no administrator that only an admin can manage machines, and Retry in a conversation whose messages couldn't be read keeps its place and the focus too.
