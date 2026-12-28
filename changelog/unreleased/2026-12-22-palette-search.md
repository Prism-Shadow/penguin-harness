# The search palette puts names first, counts truthfully and keeps the caret

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-palette-search.zh.md)

**Finding.** A match in a name now comes before a match in the grey detail, across the groups, so typing an Agent's name puts that Agent first; an exact name comes before one that starts with the word, and that before the rest. A row found only through its detail lights the matching part there. The count is the real total, or a number with `+` where the total isn't known, and a group with more finds than it lists leads to all of them from its heading. A category without finds offers to search everything. While a Chinese input method is still composing a word the list stays as it is and searches the word once it is confirmed; the characters it gives for `>`, `@` and `#` work too. A search the server did not answer says so and offers to search again, where it used to say that nothing was found.

**Scheduled tasks.** "schedule", "cron" or "定时" now finds the scheduled tasks of the current Agent. They have no page of their own, and search found nothing.

**Keys and focus.** A click anywhere in the panel leaves the caret in the field, and choosing an Agent, a folder or New chat puts it in the composer. End reaches the last row and Page Down moves a page. Enter opens the row that is lit on screen. A result that arrives later joins below that row and never takes its place. Pressed before the finds are there, Enter waits and opens the first row once that row is certain and on screen; another key, a click or closing calls it off.

**Layout.** Recent searches are two rows under the latest conversations, each removable on its own, with Clear at their heading. Headings, icons and tabs share one left edge; hints for keys that do nothing are gone; no tab is cut for a hint in English; on a phone the tab strip fades where it goes on and the placeholder fits. The place picker shows only when there is more than one place.

**Speed.** Typing and switching categories rewrite the rows that stand there, a few in each frame, where the panel used to build its whole list again.
