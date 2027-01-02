# A ticket keeps text written under its own headings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `organization`
- **PR:** [#2456](https://github.com/Prism-Shadow/penguin-harness/pull/2456)

[中文版](2026-12-23-org-ticket-headings.zh.md)

Kept the whole goal, acceptance criteria and result of an organization ticket when the text itself contained `## ` headings.

## Details

- Stored a heading typed inside a goal, acceptance criteria or result, such as `## Background`, as `\## Background` in the ticket file, and showed it in the ticket as it was typed. Everything below such a heading used to disappear from the ticket.
- Filled each section from its own heading when `penguin org ticket create --body-file` was given a file with the standard headings. The next write to such a ticket used to erase its acceptance criteria and result.
- Kept the text of every appearance when a standard section appeared more than once in a ticket file. Only the last one used to be kept.
