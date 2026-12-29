/** A CSS time in milliseconds. The built style sheet writes `.223s` where the source says `223ms`. */
export function toMs(value: string): number {
  const [, n, unit] = value.trim().match(/^([\d.]+)(ms|s)$/) ?? []
  return n ? Math.round(Number(n) * (unit === "s" ? 1000 : 1)) : 0
}
