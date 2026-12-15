/**
 * Date and time values as the native inputs write them: `YYYY-MM-DD`, `HH:mm` and
 * `YYYY-MM-DDTHH:mm`, local and without a zone. The DatePicker's values are these strings, so a
 * form posts them as a native input would and comparing two of them as text compares them in time.
 */

const pad = (n: number) => String(n).padStart(2, "0")

export interface ClockTime {
  hour: number
  minute: number
}

export function parseDate(value: string | undefined): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "")
  if (!m) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getMonth() === Number(m[2]) - 1 ? d : undefined
}

export function dateValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function parseTime(value: string | undefined): ClockTime | undefined {
  const m = /^(\d{2}):(\d{2})/.exec(value ?? "")
  if (!m) return undefined
  const hour = Number(m[1])
  const minute = Number(m[2])
  return hour < 24 && minute < 60 ? { hour, minute } : undefined
}

export function timeValue({ hour, minute }: ClockTime) {
  return `${pad(hour)}:${pad(minute)}`
}

export function parseDateTime(value: string | undefined) {
  const [d, t] = (value ?? "").split("T")
  const date = parseDate(d)
  const time = parseTime(t)
  return date && time ? { date, time } : undefined
}

/** The clock now, moved down onto the minute step. */
export function nowOnStep(step: number): ClockTime {
  const now = new Date()
  const every = Math.max(1, Math.floor(step))
  return { hour: now.getHours(), minute: Math.floor(now.getMinutes() / every) * every }
}

/** `value` held inside `[min, max]`; the zero-padded formats compare as text. */
export function clampValue(value: string, min?: string, max?: string) {
  if (min && value < min) return min
  if (max && value > max) return max
  return value
}

export function intlLocale(locale: "en" | "zh") {
  return locale === "zh" ? "zh-CN" : "en-US"
}

export type HourCycle = "h12" | "h23"

export function hourCycleOf(locale: string): HourCycle {
  const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle
  return cycle === "h11" || cycle === "h12" ? "h12" : "h23"
}

/** One day: "Jun 30, 2026"; Chinese with a space between each digit run and its character, as the
 * calendar caption writes it ("2026 年 6 月 30 日"). */
export function formatDate(date: Date, locale: string) {
  if (locale.startsWith("zh")) return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
  return date.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" })
}

/**
 * A span of days with the parts both ends share written once: "Jun 24 – 30, 2026",
 * "Jun 30 – Jul 7, 2026", "2026 年 6 月 24 日至 30 日", "2026 年 6 月 30 日至 7 月 7 日". One day reads as
 * `formatDate`. Chinese is composed here: ICU's zh interval format writes both ends in full
 * ("2026/6/24 – 2026/6/30").
 */
export function formatDateRange(from: Date, to: Date, locale: string) {
  const [y1, m1, d1] = [from.getFullYear(), from.getMonth() + 1, from.getDate()]
  const [y2, m2, d2] = [to.getFullYear(), to.getMonth() + 1, to.getDate()]
  if (y1 === y2 && m1 === m2 && d1 === d2) return formatDate(from, locale)
  if (locale.startsWith("zh")) {
    const end = y1 !== y2 ? `${y2} 年 ${m2} 月 ${d2} 日` : m1 !== m2 ? `${m2} 月 ${d2} 日` : `${d2} 日`
    return `${y1} 年 ${m1} 月 ${d1} 日至 ${end}`
  }
  const format = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" })
  return typeof format.formatRange === "function"
    ? format.formatRange(from, to)
    : `${formatDate(from, locale)} – ${formatDate(to, locale)}`
}

export function formatTime({ hour, minute }: ClockTime, locale: string, cycle: HourCycle) {
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: cycle,
  })
}

/** The locale's names for the morning and afternoon periods ("AM" / "PM", "上午" / "下午"). */
export function dayPeriodNames(locale: string): [string, string] {
  const name = (hour: number) =>
    new Intl.DateTimeFormat(locale, { hour: "numeric", hourCycle: "h12" })
      .formatToParts(new Date(2000, 0, 1, hour))
      .find((p) => p.type === "dayPeriod")?.value ?? (hour < 12 ? "AM" : "PM")
  return [name(9), name(15)]
}

/** Whether the locale writes the day period before the hour (下午2:30). */
export function periodFirst(locale: string) {
  const parts = new Intl.DateTimeFormat(locale, { hour: "numeric", hourCycle: "h12" }).formatToParts(
    new Date(2000, 0, 1, 15)
  )
  return parts.findIndex((p) => p.type === "dayPeriod") < parts.findIndex((p) => p.type === "hour")
}
