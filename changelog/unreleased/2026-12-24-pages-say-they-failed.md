# A page that couldn't be loaded says so

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `observability`, `machine`, `agent`, `organization`

[中文版](2026-12-24-pages-say-they-failed.zh.md)

When the server couldn't answer, some pages went on looking as if they were loading, and others called empty what they couldn't read. Each of the places below now says what couldn't be loaded, with a **Retry** button that keeps the keyboard's focus, and nothing beside it goes on waiting.

## Details

- The Cost Center, the list of machines, the dictation settings and a company's ticket board kept their placeholders for good.
- An Agent's **Memory**, **Keys** and **API** tabs showed the error without a way to try again.
- A group of memories that couldn't be read was called empty, and a calendar that couldn't be read looked like one with nothing planned.
- The ticket board and the calendar now open when only the list of employees can't be read.
- When the server or the network is the cause, the app also asks again by itself: after 5 seconds, then less and less often.
- The Machines page tells whoever is no administrator that only an admin can manage machines. Before, it never stopped loading for them.
