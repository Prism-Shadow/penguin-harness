# `penguin org` kept a charge below a tenth of a cent readable

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `cli`, `library/cli`, `library/organization`, `library/observability`
- **PR:** [#2051](https://github.com/Prism-Shadow/penguin-harness/pull/2051)

[中文版](2026-12-04-cli-org-subcent-cost.zh.md)

`penguin org ls`, `org show`, `org chart`, `org finance` and `org ticket show` printed a non-zero cost below `$0.001` with four significant digits, such as `$0.0000123`. Before, they printed it as `$0.0000`, so an employee or a ticket that had spent something read as if it had spent nothing. This matched how `penguin cost` and the Web App's company pages showed these amounts. Zero and amounts from `$0.001` up kept four decimals, and budgets kept two.
