# Project settings and the New Project dialog are drawn with the new component library

- **Date:** 2026-12-29
- **Type:** refactor
- **Scope:** `project`, `setting`, `web`
- **PR:** [#2586](https://github.com/Prism-Shadow/penguin-harness/pull/2586)

[中文版](2026-12-29-project-settings-from-the-kit.zh.md)

Project settings and the New Project dialog are the first screens drawn with `@prismshadow/penguin-kit`. They hold the same settings and store the same values as before. The security policy works differently in the ways listed below.

## Details

- A rule's switch in the security policy takes effect at once. Before, it waited for Save. Editing, adding and deleting a rule still wait for Save, which is shown only while something is waiting.
- A rule says in words what it stops, with an example command under it; behind the "?" after it are the name that a request for approval gives and the regular expression, for members too. The rules stand in groups on one page instead of a table with several pages.
- If the server refuses a change because of one rule's regular expression, that rule says so in its row.
- A row of the Multimodal models page has an icon for what the model does.
