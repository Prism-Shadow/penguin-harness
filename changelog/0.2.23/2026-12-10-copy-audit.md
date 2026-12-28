# Long help texts are cut to the facts, and a length cap keeps walls out

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `web`, `ui`, `landing`
- **PR:** [#2135](https://github.com/Prism-Shadow/penguin-harness/pull/2135)
- **Issue:** [#2103](https://github.com/Prism-Shadow/penguin-harness/issues/2103)

[中文版](2026-12-10-copy-audit.zh.md)

Thirteen Web App entries are shorter in both languages. They keep what the reader needs and drop
explanations of how the app is built, sentences that restate a switch, and closing appeals:

- The "?" texts of **Proxy options**, **Shortcuts**, **Import Trace**, **Add group** and the
  organization's **Org Chart**, **Calendar** and **Tickets** pages.
- The App Center's empty state, the **Call description** and **Enable policy** lines, and the
  error shown when a server's runtime predates the terminal.
- The lead of the problem report and of the request-failure details now ends "If PenguinHarness
  is at fault, please file an issue on GitHub."

Seven landing-page entries that nothing displayed are removed.

A new check fails on any Web App dictionary entry longer than 300 characters (a Chinese character
counts as 2.5). Agent prompts are exempt, and entries that explain precise behaviour, such as
deleting an organization, a messaging platform's delivery rules or where the vault is stored,
are on an allowlist with a reason. The pull-request checklist gains a line on copy length.
