# The search palette puts names first, counts truthfully and keeps the caret

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-palette-search.zh.md)

**Finding.** A match in a name now comes before a match in the grey detail, across the groups, so typing an Agent's name puts that Agent first; an exact name comes before one that starts with the word, and that before the rest. A row found only through its detail lights the matching part there. The count is the real total, or a number with `+` where the total isn't known, and a group with more finds than it lists leads to all of them from its heading. A category without finds offers to search everything. While a Chinese input method is still spelling a word the list waits for the word, and the characters it gives for `>`, `@` and `#` work too.

**Keys and focus.** A click anywhere in the panel leaves the caret in the field, and choosing an Agent, a folder or New chat puts it in the composer. End reaches the last row and Page Down moves a page. Enter always opens what the typed words find: pressed before the finds are there, it waits and opens the first row once that row is certain and on screen. Typing on, moving the highlight or closing calls it off.

**Layout.** Recent searches are two rows under the latest conversations, each removable on its own, with Clear at their heading. Headings, icons and tabs share one left edge; hints for keys that do nothing are gone; no tab is cut for a hint in English; on a phone the tab strip fades where it goes on and the placeholder fits. The place picker shows only when there is more than one place.

**Speed.** Typing and switching categories rewrite the rows that stand there, a few in each frame, where the panel used to build its whole list again.
