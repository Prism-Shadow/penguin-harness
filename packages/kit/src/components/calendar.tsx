"use client"

import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import * as React from "react"
import { useSwapAnimation } from "../lib/presence"
import { cn } from "../lib/utils"
import {
  DateLib,
  DayPicker,
  getDefaultClassNames,
  type DayButton,
  type Locale,
  type NavProps,
  UI,
  useDayPicker,
} from "react-day-picker"
import { zhCN } from "react-day-picker/locale/zh-CN"

import { Button, buttonVariants } from "./button"
import { useKitLocale } from "./kit-provider"

const zhFormatters = {
  formatCaption: (date: Date) => `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`,
  formatMonthDropdown: (date: Date) => `${date.getMonth() + 1} 月`,
  // The zh caption puts the year first, so the two dropdowns read 「2026 年 12 月」 too.
  formatYearDropdown: (date: Date) => `${date.getFullYear()} 年`,
}

const zhDateLib = new DateLib({ locale: zhCN })

/**
 * The screen-reader name of a calendar day, as the kit's Calendar gives it in each language:
 * "Today, Tuesday, December 8, 2026, selected" or 「今天，2026年12月8日 星期二，已选择」. `detail` is
 * what a custom day button shows beside the number (a cost, a count), so a reader hears it too:
 * it goes after the date, before "selected". Pass the result to `labels.labelDayButton`.
 */
function calendarDayLabel(
  locale: "en" | "zh",
  date: Date,
  modifiers: { today?: boolean; selected?: boolean },
  detail?: string
) {
  if (locale === "zh") {
    const text = zhDateLib.format(date, "PPPP")
    return `${modifiers.today ? "今天，" : ""}${text}${detail ? `，${detail}` : ""}${modifiers.selected ? "，已选择" : ""}`
  }
  const text = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
  return `${modifiers.today ? "Today, " : ""}${text}${detail ? `, ${detail}` : ""}${modifiers.selected ? ", selected" : ""}`
}

function Calendar({
  className,
  classNames,
  showOutsideDays,
  captionLayout = "label",
  buttonVariant = "ghost",
  locale: localeProp,
  labels,
  formatters,
  components,
  ...props
}: React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: React.ComponentProps<typeof Button>["variant"]
}) {
  const defaultClassNames = getDefaultClassNames()
  // Without a `locale`, the calendar speaks the KitProvider's language: weekday and month
  // names and every aria-label.
  const kitLocale = useKitLocale()
  const locale = localeProp ?? (kitLocale === "zh" ? zhCN : undefined)
  // react-day-picker's English day label reads "November 29th", which does not contain the
  // button's visible "29" as a word (axe label-content-name-mismatch); spell the day as a number.
  const englishDayLabel =
    locale === undefined
      ? {
          labelDayButton: (date: Date, modifiers: { today?: boolean; selected?: boolean }) =>
            calendarDayLabel("en", date, modifiers),
        }
      : undefined

  // Whether the last input was the pointer: a month changed by a click fades in, one moved to with
  // the arrow keys appears at once (no motion on frequent keyboard actions).
  const pointerDown = React.useRef(false)
  // Stable part components: an inline component is a new type on every render, and React would
  // remount the whole month (every day button) on each selection.
  const parts = React.useMemo<React.ComponentProps<typeof DayPicker>["components"]>(
    () => ({
      Root: ({ className, rootRef, ...props }) => {
        return (
          <div
            data-slot="calendar"
            ref={rootRef}
            onPointerDownCapture={() => {
              pointerDown.current = true
            }}
            onKeyDownCapture={() => {
              pointerDown.current = false
            }}
            className={cn(className)}
            {...props}
          />
        )
      },
      Chevron: ({ className, orientation, ...props }) => {
        if (orientation === "left") {
          return (
            <ChevronLeftIcon className={cn("pk-rtl-flip size-4", className)} {...props} />
          )
        }

        if (orientation === "right") {
          return (
            <ChevronRightIcon className={cn("pk-rtl-flip size-4", className)} {...props} />
          )
        }

        return (
          <ChevronDownIcon className={cn("size-4", className)} {...props} />
        )
      },
      DayButton: ({ ...props }) => (
        <CalendarDayButton locale={locale} {...props} />
      ),
      Nav: CalendarNav,
      MonthGrid: (gridProps: React.ComponentProps<"table">) => <CalendarMonthGrid pointer={pointerDown} {...gridProps} />,
      WeekNumber: ({ children, week: _week, ...props }) => {
        // A row header, as react-day-picker's own: the `week` object is not an attribute.
        return (
          // The digits are a quiet reference column: 12px regular, tabular, muted (a th is bold
          // by default, so the cell resets the weight and the type sits on the inner box).
          <th scope="row" {...props}>
            <div className="flex size-(--cell-size) items-center justify-center text-center text-xs font-normal text-muted-foreground tabular-nums">
              {children}
            </div>
          </th>
        )
      },
      ...components,
    }),
    [locale, components]
  )

  return (
    <DayPicker
      // Beside a second month, a day outside the month is that month's own day: shown twice, a
      // range would be drawn twice. Outside days show only in a single month, unless asked for.
      showOutsideDays={showOutsideDays ?? (props.numberOfMonths ?? 1) < 2}
      className={cn(
        "pk-calendar group/calendar bg-background in-data-[slot=card-content]:bg-transparent in-data-[slot=popover-content]:bg-transparent",
        String.raw`rtl:**:[.rdp-button\_next>svg]:rotate-180`,
        String.raw`rtl:**:[.rdp-button\_previous>svg]:rotate-180`,
        className
      )}
      captionLayout={captionLayout}
      locale={locale}
      labels={englishDayLabel || labels ? { ...englishDayLabel, ...labels } : undefined}
      formatters={{
        formatMonthDropdown: (date) =>
          date.toLocaleString(locale?.code, { month: "short" }),
        // date-fns zhCN writes 「2026年12月」; the glossary puts a half-width space between
        // Chinese and digits: 「2026 年 12 月」.
        ...(locale?.code?.startsWith("zh") ? zhFormatters : undefined),
        ...formatters,
      }}
      classNames={{
        root: cn("w-fit", defaultClassNames.root),
        months: cn(
          "relative flex flex-col gap-4 md:flex-row",
          defaultClassNames.months
        ),
        month: cn("flex w-full flex-col gap-4", defaultClassNames.month),
        nav: cn(
          "absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1",
          defaultClassNames.nav
        ),
        button_previous: cn(
          buttonVariants({ variant: buttonVariant }),
          "size-(--cell-size) min-h-0 p-0 select-none aria-disabled:opacity-50",
          defaultClassNames.button_previous
        ),
        button_next: cn(
          buttonVariants({ variant: buttonVariant }),
          "size-(--cell-size) min-h-0 p-0 select-none aria-disabled:opacity-50",
          defaultClassNames.button_next
        ),
        month_caption: cn(
          "flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)",
          defaultClassNames.month_caption
        ),
        dropdowns: cn(
          "flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium",
          defaultClassNames.dropdowns
        ),
        dropdown_root: cn(
          "pk-calendar-dropdown-root relative rounded-(--cell-radius)",
          defaultClassNames.dropdown_root
        ),
        dropdown: cn(
          "absolute inset-0 bg-popover opacity-0",
          defaultClassNames.dropdown
        ),
        caption_label: cn(
          "font-medium select-none",
          captionLayout === "label"
            ? "pk-calendar-caption text-sm"
            : "pk-calendar-caption-label flex items-center gap-1 rounded-(--cell-radius) text-sm [&>svg]:size-3.5 [&>svg]:text-muted-foreground",
          defaultClassNames.caption_label
        ),
        month_grid: cn("w-full border-collapse", defaultClassNames.month_grid),
        weekdays: cn("flex", defaultClassNames.weekdays),
        weekday: cn(
          "flex-1 rounded-(--cell-radius) text-13 font-normal text-muted-foreground select-none",
          defaultClassNames.weekday
        ),
        week: cn("mt-2 flex w-full", defaultClassNames.week),
        week_number_header: cn(
          "w-(--cell-size) font-normal select-none",
          defaultClassNames.week_number_header
        ),
        week_number: cn(
          "font-normal text-muted-foreground select-none",
          defaultClassNames.week_number
        ),
        day: cn(
          "group/day relative aspect-square h-full w-full rounded-(--cell-radius) p-0 text-center select-none [&:last-child[data-selected=true]_button]:rounded-r-(--cell-radius)",
          props.showWeekNumber
            ? "[&:nth-child(2)[data-selected=true]_button]:rounded-l-(--cell-radius)"
            : "[&:first-child[data-selected=true]_button]:rounded-l-(--cell-radius)",
          defaultClassNames.day
        ),
        range_start: cn(
          "relative isolate z-0 rounded-l-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:right-0 after:w-4 after:bg-muted",
          defaultClassNames.range_start
        ),
        range_middle: cn("rounded-none", defaultClassNames.range_middle),
        range_end: cn(
          "relative isolate z-0 rounded-r-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-muted",
          defaultClassNames.range_end
        ),
        today: cn(
          "rounded-(--cell-radius) bg-muted text-foreground data-[selected=true]:rounded-none",
          defaultClassNames.today
        ),
        outside: cn(
          // An outside day never takes the range's band: the date belongs to the next panel.
          "text-muted-foreground aria-selected:text-muted-foreground data-[selected=true]:bg-transparent data-[selected=true]:after:hidden",
          defaultClassNames.outside
        ),
        disabled: cn(
          "text-muted-foreground opacity-50",
          defaultClassNames.disabled
        ),
        hidden: cn("invisible", defaultClassNames.hidden),
        ...classNames,
      }}
      components={parts}
      {...props}
    />
  )
}

/**
 * One month's table. When the month changes from a click (the arrows, a day of the next month, a
 * dropdown), the new weeks fade in on effects.default where the old ones were, instead of
 * cutting; arrow keys across a month edge change it at once.
 */
function CalendarMonthGrid({ pointer, ...props }: React.ComponentProps<"table"> & { pointer: React.RefObject<boolean> }) {
  const { months } = useDayPicker()
  const ref = React.useRef<HTMLTableElement>(null)
  const month = months[0]?.date.getTime()
  const shown = React.useRef(month)
  const key = React.useRef(0)
  if (shown.current !== month) {
    shown.current = month
    if (pointer.current) key.current += 1
  }
  useSwapAnimation(ref, key.current)
  return <table ref={ref} {...props} />
}

/**
 * react-day-picker's month navigation, as a group instead of a `<nav>`: every calendar on a page
 * would otherwise add a landmark with the same name (axe landmark-unique), and a pair of
 * previous/next buttons is not site navigation.
 */
function CalendarNav({
  onPreviousClick,
  onNextClick,
  previousMonth,
  nextMonth,
  ...props
}: NavProps) {
  const {
    components,
    classNames,
    labels: { labelPrevious, labelNext },
  } = useDayPicker()
  return (
    <div role="group" {...(props as React.ComponentProps<"div">)}>
      <components.PreviousMonthButton
        type="button"
        className={classNames[UI.PreviousMonthButton]}
        tabIndex={previousMonth ? undefined : -1}
        aria-disabled={previousMonth ? undefined : true}
        aria-label={labelPrevious(previousMonth)}
        onClick={(e) => previousMonth && onPreviousClick?.(e)}
      >
        <components.Chevron
          disabled={previousMonth ? undefined : true}
          className={classNames[UI.Chevron]}
          orientation="left"
        />
      </components.PreviousMonthButton>
      <components.NextMonthButton
        type="button"
        className={classNames[UI.NextMonthButton]}
        tabIndex={nextMonth ? undefined : -1}
        aria-disabled={nextMonth ? undefined : true}
        aria-label={labelNext(nextMonth)}
        onClick={(e) => nextMonth && onNextClick?.(e)}
      >
        <components.Chevron
          disabled={nextMonth ? undefined : true}
          className={classNames[UI.Chevron]}
          orientation="right"
        />
      </components.NextMonthButton>
    </div>
  )
}

function CalendarDayButton({
  className,
  day,
  modifiers,
  locale,
  ...props
}: React.ComponentProps<typeof DayButton> & { locale?: Partial<Locale> }) {
  const defaultClassNames = getDefaultClassNames()

  const ref = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    if (modifiers.focused) ref.current?.focus()
  }, [modifiers.focused])

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-day={day.date.toLocaleDateString(locale?.code)}
      // A day outside the month (shown only when a caller asks) stays muted: it never takes the
      // selected or range styling, which belongs to the same date in its own month.
      data-selected-single={
        modifiers.selected &&
        !modifiers.outside &&
        !modifiers.range_start &&
        !modifiers.range_end &&
        !modifiers.range_middle
      }
      data-range-start={modifiers.range_start && !modifiers.outside}
      data-range-end={modifiers.range_end && !modifiers.outside}
      data-range-middle={modifiers.range_middle && !modifiers.outside}
      // ui-allow hand-resized: one day of a range joins its neighbours, and fills its cell
      className={cn(
        "pk-calendar-day-button relative isolate z-10 focus-visible:z-20 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal data-[range-end=true]:rounded-(--cell-radius) data-[range-end=true]:rounded-r-(--cell-radius) data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-muted data-[range-middle=true]:text-foreground data-[range-start=true]:rounded-(--cell-radius) data-[range-start=true]:rounded-l-(--cell-radius) data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground dark:hover:text-foreground [&>span]:text-xs [&>span]:opacity-70",
        defaultClassNames.day,
        className
      )}
      {...props}
    />
  )
}

export { Calendar, CalendarDayButton, calendarDayLabel }
