# Pages Agents build keep to a phone's width and show where the keyboard is

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `library/ui-rules`, `plugins/software-development`, `plugins/agent-development`

[中文版](2026-12-24-pages-fit-and-show-focus.zh.md)

In an app an Agent built, a list to choose from was as wide as its longest name. One long name pushed it off a phone's screen, and the whole page scrolled sideways. It now gives way instead, and a short list keeps its width.

## Details

- The guides for Agents say three things they left out: what `--ui-focus-ring` holds (a whole line, not a colour, so a control doesn't lose its ring), that room for a scrollbar is kept on the part that scrolls (on the whole page it shows as a bright strip beside an open dialog), and that nothing a person typed is changed or cut without a word.
- A check of the source names `--ui-focus-ring` used as a colour.
- A page's own width for a list wins over the new one, and a list in a table keeps its width.
- A long list placed straight in a row that can't wrap, without a label round it, can still reach past the edge, by much less than before.
