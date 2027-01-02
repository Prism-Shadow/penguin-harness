# Text typed while a form saves is no longer lost

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `organization`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2488](https://github.com/Prism-Shadow/penguin-harness/pull/2488), [#2495](https://github.com/Prism-Shadow/penguin-harness/pull/2495)

[中文版](2026-12-25-typed-while-saving.zh.md)

- In a settings form, text you typed after pressing Save was replaced as soon as the server answered. It now stays in the form, still to be saved. This applies to an Agent's settings and prompts, a Project's name and new-chat defaults, the upload limits and the proxy address.
- A ticket's progress note, a new member's id and the address of a browser page are no longer cleared if you typed on while they were being sent, and an edited section of a ticket stays open.
- In a company's Calendar, the form of an event takes no typing while it is being saved, and its button shows that it is working. Before, words typed in that moment were lost when the save closed the form. If the save fails, the form can be edited again.
