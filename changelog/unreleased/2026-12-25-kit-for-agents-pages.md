# Agents know which component to use for what, and start from a finished app

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `agent-development`, `software-development`, `kit`, `web`

[中文版](2026-12-25-kit-for-agents-pages.zh.md)

An Agent that builds an app now finds an index in its guide: for each thing people meet, such as a form, a delete or a chart, the component to use and the page that explains it. It starts from one of four finished apps instead of an empty page.

## Details

- The index has 75 lines and leads to one short file for each component and each flow. All of it is on the disk, without a network, and is generated from the component library's own documentation.
- The four apps to start from: a list with a form, a dashboard, one item in detail, and a document to print.
- New app pages are written with Penguin Kit. Apps that exist keep running as they are.
- One command makes the whole package from such an app, with its name and titles in English and Chinese.
- What an Agent reads before its first file is one page of 13 KB instead of 64. Every other chapter is a file of its own, read when it is needed.
- The start page's app examples and **Create with AI** in the App Center name only the `penguin-plugin` Skill, so an Agent no longer reads two guides for one page.
- The `web-design` Skill sends pages for PenguinHarness to `penguin-plugin` in its first lines, and no longer brings a second set of colors and controls.
