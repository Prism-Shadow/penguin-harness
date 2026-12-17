
# 公司预算指标遵循组织配置的阈值

- **Date:** 2026-10-27
- **Type:** fix
- **Scope:** `library`, `web`, `docs`
- **PR:** [#1372](https://github.com/Prism-Shadow/penguin-harness/pull/1372)
- **Issue:** [#737](https://github.com/Prism-Shadow/penguin-harness/issues/737)

[English](2026-10-27-company-budget-thresholds.md)

公司模式的预算指标改按组织的 `budget_warn_ratio` 与 `budget_pause_ratio` 着色，不再固定为 80% / 100%。

## 细节

- **概览与组织图。** 支出环、预算条和每张员工卡片在达到预警比例时取 attention、达到暂停比例时取 danger。`GET …/organizations/:orgId/chart` 新增返回 `budgetWarnRatio` 与 `budgetPauseRatio`。
- **财务。** 概况环与每位员工的进度条取该员工本周期的告警与暂停标记，与状态列显示的标记一致。占比卡片写出组织的两个比例，`GET …/organizations/:orgId/finance` 也返回 `budgetWarnRatio` 与 `budgetPauseRatio`。告警行与说明文字改称预警比例与暂停比例，不再写死 80% 与 100%。