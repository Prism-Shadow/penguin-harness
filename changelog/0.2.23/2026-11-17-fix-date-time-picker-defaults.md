# UI: keep time-wheel picks within bounds in `DateTimeField` and close open calendar menus on `Today`

- **Date:** 2026-11-17
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#1602](https://github.com/Prism-Shadow/penguin-harness/pull/1602)

[中文版](2026-11-17-fix-date-time-picker-defaults.zh.md)

In `DateTimeField`, a time picked on the wheels before any date kept its hour and minute when today fell outside `[min, max]`, instead of being overwritten by the bound's time, and the `Today` shortcut closed an open month or year menu so the day grid showed again instead of staying hidden behind it.

## Details

- `DateTimeField` (`packages/ui/src/components/forms/date-time/date-time-field.tsx`) clamped today with `clampDate(today, low, high)` as the default date for both `MonthCalendar` `initial` and `TimeWheels` `onChange`, so wheel edits kept the selected hour and minute when `min` is in the future or `max` is in the past.
- `MonthCalendar` (`packages/ui/src/components/forms/date-time/month-calendar.tsx`) reset `menu` to `null` when an external `selected` update (such as clicking `Today` in `DateTimeField`) moves focus to the selected date.
- DOM tests in `packages/ui/test/date-picker.dom.test.ts` covered wheel picks with future `min` and past `max`, and clicking `Today` while the month menu is open after paging away.
