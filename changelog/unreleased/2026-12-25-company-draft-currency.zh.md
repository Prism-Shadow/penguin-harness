# 切换货币后，预算的金额不会变

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `organization`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2490](https://github.com/Prism-Shadow/penguin-harness/pull/2490)

[English](2026-12-25-company-draft-currency.md)

- 按人民币填写的预算，在切换货币后仍是同一笔钱：¥700 不会再被当成 $700 保存。新建公司、招募员工、修改员工预算和财务页都是如此。没填完的新建公司表单，换了货币再打开时会恢复为默认金额。
