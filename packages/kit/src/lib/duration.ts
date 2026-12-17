import * as React from "react"

/**
 * A duration the way a transcript says it: `850ms`, `12s`, `1m 5s`, `2h 3m`; in Chinese `12 秒`,
 * `1 分 5 秒`. Seconds are whole past ten, one decimal below it, so a fast tool call does not read
 * as `0s`.
 */
export function formatDuration(ms: number, locale: "en" | "zh" = "en"): string {
  const zh = locale === "zh"
  if (!Number.isFinite(ms) || ms < 0) ms = 0
  if (ms < 1000) return zh ? `${Math.round(ms)} 毫秒` : `${Math.round(ms)}ms`
  const totalSeconds = ms / 1000
  if (totalSeconds < 10) {
    const s = Math.floor(totalSeconds * 10) / 10
    return zh ? `${s} 秒` : `${s}s`
  }
  const whole = Math.floor(totalSeconds)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  if (h > 0) return zh ? `${h} 小时 ${m} 分` : `${h}h ${m}m`
  if (m > 0) return zh ? `${m} 分 ${s} 秒` : `${m}m ${s}s`
  return zh ? `${s} 秒` : `${s}s`
}

/**
 * Milliseconds since `since` (an epoch time), ticking once a second while `running`. Returns
 * undefined without a start, so a caller can show nothing rather than a wrong zero.
 */
export function useElapsed(since: number | undefined, running: boolean): number | undefined {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!running || since === undefined) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [running, since])
  if (since === undefined) return undefined
  return Math.max(0, now - since)
}

/** Replaces `{name}` placeholders in a kit string. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  )
}
