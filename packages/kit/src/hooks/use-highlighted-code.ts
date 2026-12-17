import * as React from "react"

import {
  getCachedHighlight,
  highlightCacheKey,
  highlightCodeOffThread,
  resolveHighlightLanguage,
} from "../lib/highlighter"

export function useHighlightedCode(value: string, language: string, enabled = true): React.ReactNode[] {
  const code = value.endsWith("\n") ? value.slice(0, -1) : value
  const lang = resolveHighlightLanguage(language)
  const cacheKey = lang ? highlightCacheKey(lang, code) : null
  const cached = cacheKey ? getCachedHighlight(cacheKey) : undefined

  const [settled, setSettled] = React.useState<{ key: string; lines: React.ReactNode[] } | null>(null)

  React.useEffect(() => {
    if (!enabled || !lang || !cacheKey || cached) return
    let cancelled = false
    void highlightCodeOffThread(code, lang).then((lines) => {
      if (!cancelled && lines) {
        setSettled({ key: cacheKey, lines })
      }
    })
    return () => {
      cancelled = true
    }
  }, [enabled, lang, cacheKey, code, cached])

  const plainLines = React.useMemo(() => code.split("\n"), [code])

  if (cached) return cached
  if (cacheKey && settled?.key === cacheKey) return settled.lines
  return plainLines
}
