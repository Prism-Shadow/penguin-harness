# A button in an app keeps its label when you point at it

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `plugins`

[中文版](2026-12-23-workbench-page-rules-win.zh.md)

In an app with colours of its own, a button could lose its label the moment you pointed at it: PenguinHarness painted its own hover colour under the app's text. In dark mode, ten kinds of button in a flashcard app did this, and in Image Studio the quick choices and "Generate image". An app's own colours now hold in every state.

## Details

- A page's own rules win over the shared stylesheet, `/workbench-ui.css`, as it always said: none of its selectors weighs more than one class, and a test reads the whole file for one that does. A page's general `:focus-visible` rule and a hover written for one class now take effect too.
- A page without a stylesheet of its own looks as before, in every theme and state.
- A button that a page gives a background, or clears of one, no longer gets the shared hover colour. Without a `:hover` rule of its own it shows the pointer only. AI Slides got such a rule for its toolbar, its file menu and its preview arrows.
