# `penguin org` 不再把低于千分之一美元的花费显示成零

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `cli`, `library/cli`, `library/organization`, `library/observability`
- **PR:** [#2051](https://github.com/Prism-Shadow/penguin-harness/pull/2051)

[English](2026-12-04-cli-org-subcent-cost.md)

`penguin org ls`、`org show`、`org chart`、`org finance` 与 `org ticket show` 对低于 `$0.001` 的非零花费改为以四位有效数字显示，例如 `$0.0000123`。此前显示为 `$0.0000`，花过钱的员工或工单看起来像一分没花。这与 `penguin cost` 和 Web App 公司页面的显示方式一致。零值和 `$0.001` 及以上的金额仍保留四位小数，预算仍保留两位。
