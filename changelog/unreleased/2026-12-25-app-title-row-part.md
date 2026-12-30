# The component kit has the title row of an app's page

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `kit-site`

[中文版](2026-12-25-app-title-row-part.zh.md)

`AppTitleRow` puts the title and the buttons of an app's page on the window's top row and hears what is pressed there. Where the window has no such row, it draws the same row on the page. Each built-in app had its own copy of that code before. An entry of a button's menu can open a menu of its own beside it. An app shown inside another page says which heading level its title has there (`headingLevel`).
