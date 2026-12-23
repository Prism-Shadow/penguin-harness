# A group closed right after it opens leaves the page

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2446](https://github.com/Prism-Shadow/penguin-harness/pull/2446)

[中文版](2026-12-23-fold-turns-back.zh.md)

A folding body (`Fold`: a work group's rows, a tool call's output, a session group in the sidebar) that was closed before the browser had drawn the first frame of its opening stayed in the page, hidden and inert, until it was opened and closed again. It now leaves at once, also when the page around it is hidden while it closes. A body reopened before the first frame of its closing likewise comes to rest open, instead of staying clipped as if it still moved.
