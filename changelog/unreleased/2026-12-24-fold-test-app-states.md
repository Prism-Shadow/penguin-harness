# The test of the folding page no longer trips over an app that is being built

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `web`

[中文版](2026-12-24-fold-test-app-states.zh.md)

"Nothing on a page jumps as the sidebar folds" sometimes reported that an app's button or icon in the App Center was gone, though nothing on screen was missing. The app had just finished building: its mark had all but faded, or its name lost the word for the state while its copy still said it. The test now waits until no app on the page is being built, and knows a copy by the name the card had at the press.
