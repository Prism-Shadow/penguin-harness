# Text typed while a form saves is no longer lost

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2488](https://github.com/Prism-Shadow/penguin-harness/pull/2488)

[中文版](2026-12-25-typed-while-saving.zh.md)

In a settings form, text you typed after pressing Save was replaced as soon as the server answered. It now stays in the box as an unsaved edit, also when you empty the box or type the old text again. This applies to an Agent's overview, prompt, runtime settings and memory prompts, to the prompts on its Skills, Vault and Schedules tabs, to a Project's name and new-chat defaults, and to the upload limits and the proxy address.

A ticket's progress note, a new member's id and the address of a browser page are likewise no longer cleared if you typed on while they were being sent, and an edited section of a ticket stays open.
