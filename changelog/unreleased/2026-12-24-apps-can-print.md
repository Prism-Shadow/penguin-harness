# Print buttons in apps work

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `agent-development`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2483](https://github.com/Prism-Shadow/penguin-harness/pull/2483)

[中文版](2026-12-24-apps-can-print.zh.md)

A print button in an app that an Agent built for you did nothing: PenguinHarness shows apps in a frame that may not open the browser's print window. It now opens, and prints the app's page alone.

## Details

- The print shows the page as it stands: what you typed and chose, drawings, and all rows of a list that scrolls on screen. It is always on a light ground, also when PenguinHarness is dark.
- Apps you already have need no change.
- A page still can't open the browser's own `alert`, `confirm` and `prompt` windows, which would stop all of PenguinHarness.
- A page that opens a window of its own and prints there still can't. The guide for apps tells Agents to print with `window.print()` in the page itself.
