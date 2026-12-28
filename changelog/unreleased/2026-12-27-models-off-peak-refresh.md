# Refresh off-peak model prices on schedule boundaries and tab return

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `library/model`, `web`
- **PR:** [#2550](https://github.com/Prism-Shadow/penguin-harness/pull/2550)

[中文版](2026-12-27-models-off-peak-refresh.zh.md)

Aligned the Models page's off-peak refresh timer in `library/model/src/web/models/models-page.tsx` to each active schedule's fixed `utcOffsetMinutes` and unified the timestamp used across card prices, discount badges, and price sorting.

## Details

- Scheduled the next boundary wake from active `row.offPeak` and catalog `offPeakDiscount` `utcOffsetMinutes` values (`nextScheduleHourMs`) instead of the browser's local top of the hour, so non-whole-hour viewer zones (such as `UTC+05:30` crossing Beijing `09:00` at local `06:30`) and non-whole-hour synced schedules (such as `UTC+05:45` and `UTC-03:30`) refresh on time, with no timer or listeners attached when no loaded row carries a schedule.
- Replaced the tick counter in `useHourTick` with one shared epoch-millisecond reading passed to both `sortModelGroups` and `ModelCard`'s `discountedPrice`, keeping card prices, discount badges, and price-sorted order on the same instant when filtering or re-sorting.
- Re-armed the boundary timer from the current wall clock on visible `visibilitychange` and `window` `focus` events, advancing the shared reading whenever a schedule boundary passed while the tab was hidden or suspended.
