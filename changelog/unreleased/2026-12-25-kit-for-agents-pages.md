# Agents know which component to use for what, and start from a finished app

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `agent-development`, `software-development`, `kit`

[中文版](2026-12-25-kit-for-agents-pages.zh.md)

An Agent that builds an app now finds an index in its guide: for each thing people meet, such as a form, a delete or a chart, the component to use and the page that explains it. It starts from one of four finished apps instead of an empty page.

## Details

- The index has 73 lines and leads to one short file for each component and each flow. All of it is on the disk, without a network, and is generated from the component library's own documentation.
- The four apps to start from: a list with a form, a dashboard, one item in detail, and a document to print.
- New app pages are written with Penguin Kit. Apps that exist keep running as they are.
- The `web-design` Skill sends pages for PenguinHarness to `penguin-plugin` in its first lines, and no longer brings a second set of colors and controls.
