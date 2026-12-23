# Lines and lists stay separate in the exported PowerPoint file

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `plugins`
- **PR:** [#2463](https://github.com/Prism-Shadow/penguin-harness/pull/2463)

[中文版](2026-12-23-slides-powerpoint-lines.zh.md)

Kept every line of a slide's text on a line of its own when Slides exports to PowerPoint.

## Details

- Exported lines, headings and list items as separate paragraphs. A list of `One` and `Two` used to arrive as `OneTwo`.
- Gave bulleted and numbered lists their bullets and numbers.
- Did the same for the text of table cells.
