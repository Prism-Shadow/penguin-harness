# Separate links for each published Workbench version

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/workbench`
- **PR:** [#2601](https://github.com/Prism-Shadow/penguin-harness/pull/2601)

[中文版](2026-12-27-published-sites.zh.md)

Publish a Workbench to a configured `SiteHost` plugin to get an immutable link per version, list published versions, or withdraw a specific link. Workbenches can also provide an optional `WorkbenchSiteBuilder` to emit a static site directory on publish, and `WorkbenchMain.handle` receives non-blocking lifecycle notifications.
