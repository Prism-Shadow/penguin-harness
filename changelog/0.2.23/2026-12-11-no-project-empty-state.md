# Web: no Project is an empty state, not a page that loads forever

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`, `project`, `session`
- **PR:** [#2157](https://github.com/Prism-Shadow/penguin-harness/pull/2157)
- **Issue:** [#2155](https://github.com/Prism-Shadow/penguin-harness/issues/2155)

[中文版](2026-12-11-no-project-empty-state.zh.md)

- A user with no Project at all (the server's Project list answers empty) no longer sees the sidebar, the Project switcher and the chat page stay on their skeletons and "Loading…" for good. The Agent and Session lists settle as loaded and empty, the switcher reads "No Project yet" and still offers New Project, and the chat page shows an empty state with a New Project button that opens the same create dialog the switcher does (`?newProject=1`).
- While the list is empty the page reads it again in the background — from one second, doubling to every thirty seconds, for about five minutes, then whenever the window becomes visible or focused again — so a Project that appears later is opened without a reload. These re-reads do not put the page back into its loading state.
- Losing the only Project (access removed, or deleted elsewhere) lands in the same empty state.
- A Project whose Agent list is read and empty no longer leaves the Session list loading either.
