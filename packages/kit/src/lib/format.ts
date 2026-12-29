/**
 * A token count the way every agent part writes it, in both languages: `850`, `1.8K`, `6.4K`,
 * `61K`, `182K`, `1.2M`. One convention, so the same quantity never reads `6.1 万` in one part
 * and `61K` in the next: K and M are what model limits are quoted in (200K, 1M) in Chinese too.
 * One decimal below ten of a unit, none from ten up; below a thousand the plain number.
 */
export function formatTokenCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) n = 0
  if (n < 1000) return String(Math.round(n))
  for (const [unit, size] of UNITS) {
    const scaled = n / size
    // 999,950 would round to "1000K": hand it to the next unit instead.
    if (scaled >= 999.5 && unit !== "B") continue
    const text = scaled < 9.95 ? scaled.toFixed(1).replace(/\.0$/, "") : String(Math.round(scaled))
    return `${text}${unit}`
  }
  return String(Math.round(n))
}

const UNITS = [
  ["K", 1e3],
  ["M", 1e6],
  ["B", 1e9],
] as const
