# A page stays in the panel it was put in

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2383](https://github.com/Prism-Shadow/penguin-harness/pull/2383)

[中文版](2026-12-23-page-keeps-its-panel.zh.md)

App Center or an app moved to a conversation's bottom panel jumped back to the right panel as soon as it was clicked, and the click was lost. A page now stays where it was put, also after a reload, and an app opened from App Center opens in the panel App Center is in. A page opens on the right only when it has no place yet and nothing says where it was asked for. With a page in each panel, both are shown; before, the panel that was not in use stayed empty.
