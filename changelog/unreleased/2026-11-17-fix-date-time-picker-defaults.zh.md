# UI：修复 `DateTimeField` 跨边界调时间丢值及点选“今天”不关闭年月菜单的问题

- **Date:** 2026-11-17
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#1602](https://github.com/Prism-Shadow/penguin-harness/pull/1602)

[English](2026-11-17-fix-date-time-picker-defaults.md)

在 `DateTimeField` 中，当“今天”落在 `[min, max]` 之外时，未先选日期而直接在滚轮上选的时间保留所选的时分，不再被边界的时间覆盖；月份或年份菜单打开时点击“今天”会关闭菜单，日期网格随之重新显示，不再被菜单遮住。

## 细节

- `DateTimeField`（`packages/ui/src/components/forms/date-time/date-time-field.tsx`）改用 `clampDate(today, low, high)` 作为 `MonthCalendar` 的 `initial` 与 `TimeWheels` 的 `onChange` 默认日期，在 `min` 位于未来或 `max` 位于过去时保留滚轮选出的时分。
- `MonthCalendar`（`packages/ui/src/components/forms/date-time/month-calendar.tsx`）在外部 `selected` 变化（如在 `DateTimeField` 中点击“今天”）跳转焦点时把 `menu` 重置为 `null`。
- 在 `packages/ui/test/date-picker.dom.test.ts` 中补充了未来 `min`、过去 `max` 下转动时间滚轮及翻月打开月份菜单后点击“今天”的 DOM 测试。
