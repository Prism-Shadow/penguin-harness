import {
  formatDateTime,
  formatMonthDay,
  formatRelativeDays,
  formatYearMonthDay,
  localYmd,
} from "@prismshadow/penguin-web/internal";

/**
 * A memory's date as the rest of the app writes one: today / yesterday when recent, otherwise the
 * month and day ('Dec 13' / '12月13日'). `updatedAt` is the calendar date the memory's own
 * frontmatter states (read as written, no timezone round trip); `modifiedAt` is the file's mtime,
 * an instant, so it is read on the viewer's calendar.
 */
export function memoryDate(
  row: { updatedAt?: string; modifiedAt?: string },
  locale: "zh" | "en",
): string | null {
  let ymd: string | null = null;
  if (row.updatedAt !== undefined) {
    ymd = /^\d{4}-\d{2}-\d{2}/.exec(row.updatedAt)?.[0] ?? null;
    if (ymd === null) {
      const d = new Date(row.updatedAt);
      if (Number.isNaN(d.getTime())) return row.updatedAt;
      ymd = localYmd(d);
    }
  } else if (row.modifiedAt !== undefined) {
    const d = new Date(row.modifiedAt);
    if (Number.isNaN(d.getTime())) return null;
    ymd = localYmd(d);
  }
  if (ymd === null) return null;
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (ymd === localYmd(today) || ymd === localYmd(yesterday)) {
    const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
    return formatRelativeDays(new Date(y, m - 1, d).toISOString(), locale);
  }
  return formatMonthDay(ymd, locale);
}

/** The same date in full, for the hint on it: with its time where one is known. */
export function memoryDateInFull(
  row: { updatedAt?: string; modifiedAt?: string },
  locale: "zh" | "en",
): string | undefined {
  if (row.updatedAt !== undefined) {
    return /^\d{4}-\d{2}-\d{2}$/.test(row.updatedAt)
      ? formatYearMonthDay(row.updatedAt, locale)
      : formatDateTime(row.updatedAt);
  }
  return row.modifiedAt === undefined ? undefined : formatDateTime(row.modifiedAt);
}
