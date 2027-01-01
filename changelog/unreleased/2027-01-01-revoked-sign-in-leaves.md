# A window whose sign-in was ended goes to the sign-in page

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[中文版](2027-01-01-revoked-sign-in-leaves.zh.md)

When the server ended a sign-in, for example after a sign-out in another tab, an open window could stay on its page as if still signed in, with every action failing until it was left and focused again. The connection that finds out now tells the page, which goes to the sign-in page within a few seconds.
