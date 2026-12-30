# Agents know which component to use for what, and start from a finished app

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `agent-development`, `software-development`, `kit`, `web`

[中文版](2026-12-25-kit-for-agents-pages.zh.md)

An Agent that builds an app now finds an index in its guide: for each thing people meet, such as a form, a delete or a chart, the component to use and the page that explains it. It starts from one of seven finished apps instead of an empty page, and uses the buttons, fields, menus and cards of PenguinHarness as they are, so an app looks and works like the rest.

## Details

- The index leads to one short file for each component and each flow. All of it is on the disk, without a network, and is generated from the component library's own documentation.
- The apps to start from: a list with a form, a dashboard, one item in detail, a document to print, a board whose cards move from column to column, a chat with an Agent, and an app with settings of its own.
- Eleven pieces of a page are ready to copy too, such as a list with a search and actions on several rows, an upload with its progress, or a question to an Agent. Each has both languages and its loading, empty and failed states.
- New app pages are written with Penguin Kit. Apps that exist keep running as they are.
- One command makes the whole package from such an app, with its name and titles in English and Chinese.
- What an Agent reads before its first file is half as long as before. Every other chapter is a file of its own, read when it is needed.
- The start page's app examples and **Create with AI** in the App Center name only the `penguin-plugin` Skill, so an Agent no longer reads two guides for one page.
- The `web-design` Skill sends pages for PenguinHarness to `penguin-plugin` in its first lines, and no longer brings a second set of colors and controls.
- The Skill's check no longer gives up after 30 seconds while the server is still loading an app. It says "Still loading" every 15 seconds and waits up to 5 minutes for each answer.
