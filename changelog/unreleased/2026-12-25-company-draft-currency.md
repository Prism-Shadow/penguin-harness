# A budget keeps its money when the currency changes

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `organization`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2490](https://github.com/Prism-Shadow/penguin-harness/pull/2490)

[中文版](2026-12-25-company-draft-currency.zh.md)

- A budget typed in ¥ stays that money when the currency changes: 700 in ¥ is no longer sent, or read back later, as $700. This holds for a new company, hiring, an employee and the Finance page. A new company's unfinished form starts from its default amount when it is opened again in another currency.
