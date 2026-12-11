
# Honor configured company budget thresholds

- **Date:** 2026-10-27
- **Type:** fix
- **Scope:** `library`, `web`, `docs`
- **PR:** [#1372](https://github.com/Prism-Shadow/penguin-harness/pull/1372)
- **Issue:** [#737](https://github.com/Prism-Shadow/penguin-harness/issues/737)

[中文版](2026-10-27-company-budget-thresholds.zh.md)

Company mode's budget meters follow the organization's `budget_warn_ratio` and `budget_pause_ratio` instead of a fixed 80% / 100%.

## Details

- **Overview and org chart.** The spend ring, the budget bar and each employee card turn attention at the warning ratio and danger at the pause ratio. `GET …/organizations/:orgId/chart` now returns `budgetWarnRatio` and `budgetPauseRatio` for the chart.
- **Finance.** The KPI ring and each employee's meter take the employee's warned and paused marks for the period, the same marks the state column shows. The ratio tile states the organization's two ratios, and `GET …/organizations/:orgId/finance` returns them as `budgetWarnRatio` and `budgetPauseRatio`. The alert rows and the help text name the warning and pause ratios instead of 80% and 100%.