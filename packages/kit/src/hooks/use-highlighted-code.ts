import * as React from "react"

import {
  colouredStart,
  getCachedHighlight,
  highlightCacheKey,
  highlightCodeOffThread,
  resolveHighlightLanguage,
  type ColouredCode,
} from "../lib/highlighter"

/**
 * The lines of a code whose start has its colours: that start as it is, and what follows plain.
 * A colour never depends on what comes after it, so the start keeps its own while more is written.
 */
function continueColoured(start: ColouredCode, code: string): React.ReactNode[] {
  const [end = "", ...more] = code.slice(start.code.length).split("\n")
  const last = start.lines.at(-1)
  const lines = start.lines.slice(0, -1)
  lines.push(end === "" ? last : [...(Array.isArray(last) ? last : [last]), end])
  return lines.concat(more)
}

export function useHighlightedCode(value: string, language: string, enabled = true): React.ReactNode[] {
  const code = value.endsWith("\n") ? value.slice(0, -1) : value
  const lang = resolveHighlightLanguage(language)
  const cacheKey = lang ? highlightCacheKey(lang, code) : null
  const cached = cacheKey ? getCachedHighlight(cacheKey) : undefined

  // One question at a time: text written while the worker is at it is asked for after its answer,
  // so a long block never waits behind the texts it has outgrown.
  const asking = React.useRef(false)
  const [answer, setAnswer] = React.useState<(Omit<ColouredCode, "lines"> & { lines: React.ReactNode[] | null }) | null>(null)
  const answered = answer !== null && answer.lang === lang && answer.code === code

  React.useEffect(() => {
    if (!enabled || !lang || cached || answered || asking.current) return
    asking.current = true
    const settle = (lines: React.ReactNode[] | null) => {
      asking.current = false
      setAnswer({ lang, code, lines })
    }
    highlightCodeOffThread(code, lang).then(settle, () => settle(null))
  }, [enabled, lang, code, cached, answered, answer])

  const start = lang && !cached && !(answered && answer.lines) ? colouredStart(lang, code) : undefined
  const plainOrStarted = React.useMemo(
    () => (start ? continueColoured(start, code) : code.split("\n")),
    [start, code]
  )

  if (cached) return cached
  if (answered && answer.lines) return answer.lines
  return plainOrStarted
}
