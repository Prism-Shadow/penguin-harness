# Web App: classes used only in a plugin's web half reach the stylesheet

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `task-manager`, `storage`, `browser-automation`
- **PR:** [#2191](https://github.com/Prism-Shadow/penguin-harness/pull/2191)

[中文版](2026-12-14-plugin-styles-source.zh.md)

The Web App's stylesheet told Tailwind to scan `plugins/*/src/web`. A pattern with a wildcard is matched against file paths, so that one matched no file and scanned nothing: a utility class written only in a plugin's web half never entered the built CSS, and the element rendered without it. The line now names files (`plugins/*/src/web/**/*.{ts,tsx}`), as the domains' line already did, and the built stylesheet gains 15 classes:

- **Task Manager:** the Tokens, CPU and memory columns widen on wider screens as designed; a row's open button also shows while focus is inside the row; the chevron of a process list keeps its gap to the row's status icon.
- **Storage** (Settings › Storage): the per-Project breakdown rows lay out as their three-column grid (name, bar, size); folder sizes keep their fixed width; the first-measurement box keeps its minimum height; the two filters of **Manage chats** keep their fixed width on wider screens.
- **Browser** (desktop app): the start page lays its sites out in six columns in a wide panel and draws their icon plates; the address bar's border darkens on focus in the light theme, as it already did in the dark one, and its suggestion list stops at a maximum height; the steps in **Connect your Chrome** have muted numbers.

A new suite, `packages/web/test/stylesheet-sources.test.ts`, compiles the stylesheet with Tailwind and fails when any `@source` line scans no file, or when any file of the UI package, a plugin web half or a domain web half is left unscanned.
