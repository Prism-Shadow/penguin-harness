# A goal keeps its token budget when you leave the page

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[中文版](2026-12-24-goal-budget-kept-on-leaving.zh.md)

Leaving a page while a goal's budget field was open saved what the field held at that moment: an emptied field turned a limit into "Budget unlimited" without a word, a half typed "5" into a budget of 5. Now leaving the page saves nothing, and the budget is what it was. Enter, the save button and a click beside the field save as before; if that click leads to another page, a new number counts, but an emptied field does not remove the limit.
