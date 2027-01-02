# Run a Workbench page on a separate site

- **Date:** 2027-01-01
- **Type:** feature
- **Scope:** `library/workbench`
- **PR:** [#2628](https://github.com/Prism-Shadow/penguin-harness/pull/2628)

[简体中文](2027-01-01-isolated-workbench.zh.md)

A Workbench author can set `isolated: true` on a static page in `WebModule.sessionTabs`. App Center opens it without access to the signed-in Harness API. The page needs no SDK. If the separate site is unavailable, Harness does not run the page on its own origin.
