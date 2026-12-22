# A button in an app keeps its label when you point at it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `plugins`

[中文版](2026-12-23-workbench-page-rules-win.zh.md)

In an app with colours of its own, a button could lose its label the moment you pointed at it: PenguinHarness painted its own hover colour under the app's text. In dark mode, ten kinds of button in a flashcard app did this, and in Image Studio the quick choices and "Generate image". An app's own colours now hold in every state.

## Details

- Under the pointer, the shared stylesheet `/workbench-ui.css` changes a button's background only where the app gave it none, and an app's own hover takes effect. At rest every rule weighs what it did, so an app looks as before.
- The focus ring has two colours, the text's and the page's, so it stands out from any colour an app puts behind it; before, it was lost on an area in the accent colour. Links have it too. It still shows on a field or a button where an app writes `outline: none` for the control itself, not where it does so for `:focus`.
- A page without a stylesheet of its own looks as before, the focus ring apart, in every theme and state.
- A button that a page gives a background, or clears of one, no longer gets the shared hover colour. Without a `:hover` rule of its own it shows the pointer only. AI Slides got such a rule for its toolbar, its file menu and its preview arrows.
