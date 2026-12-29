import type { GrammarState, HighlighterCore } from "shiki/core"
import { getHighlighter, languages } from "./shiki"

/**
 * Shiki leaves the rest of a line without colours after half a second. The first lines of a
 * language take longer than that on a busy machine, and the page does not wait for this thread.
 */
const TIME_LIMIT_MS = 10_000

/**
 * A longer line stays without colours. Its spans, up to one in three characters, are drawn by the
 * page in one go: 1.6 ms for this many. And the time to find them grows with the square of the
 * length: other code waits meanwhile.
 */
const LINE_LIMIT = 3000

/** `from`: the lines before this one are coloured already, by a worker that had `grammars`. */
type Req = { id: number; code: string; lang: string; from?: number; grammars?: number }
type Tok = { c: string; k?: string; f?: number }
/** `from`: the line the answer starts at, the first one when the asker's lines are out of date. */
type Res = { id: number; tokens?: Tok[][]; from?: number; grammars?: number; error?: string }

/**
 * Where the last few codes stood after their last whole line, so one that is still being written is
 * read from there and not from its first line each time.
 *
 * `grammars` is how many languages were loaded. One more can change another that embeds it (a
 * Markdown fence gets its colours once its language is there): what was read before is out of date.
 */
interface Place {
  lang: string
  grammars: number
  head: string
  lines: number
  state: GrammarState | undefined
}
const PLACES = 8
let places: Place[] = []

function tokenize(shiki: HighlighterCore, code: string, lang: string, from: number, grammars: number) {
  const options = {
    lang,
    theme: "penguin",
    tokenizeTimeLimit: TIME_LIMIT_MS,
    tokenizeMaxLineLength: LINE_LIMIT,
  }
  if (lang === "ansi") {
    return code.split("\n").slice(from).flatMap((line) => shiki.codeToTokens(line, options).tokens)
  }
  const place = places
    .filter((p) => p.lang === lang && p.grammars === grammars && p.lines <= from && code.startsWith(p.head))
    .sort((a, b) => b.lines - a.lines)[0]
  const { head, lines, state } = place ?? { head: "", lines: 0, state: undefined }
  const rest = code.slice(head.length)
  const cut = rest.lastIndexOf("\n")
  if (cut === -1) {
    return shiki.codeToTokens(rest, { ...options, grammarState: state }).tokens.slice(from - lines)
  }
  const whole = shiki.codeToTokens(rest.slice(0, cut), { ...options, grammarState: state })
  const next: Place = {
    lang,
    grammars,
    head: code.slice(0, head.length + cut + 1),
    lines: lines + whole.tokens.length,
    state: whole.grammarState,
  }
  places = [next, ...places.filter((p) => p !== place)].slice(0, PLACES)
  const last = shiki.codeToTokens(rest.slice(cut + 1), { ...options, grammarState: next.state })
  return [...whole.tokens, ...last.tokens].slice(from - lines)
}

const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<Req>) => void) | null
  postMessage(msg: Res): void
}

scope.onmessage = (event) => {
  const { id, code, lang } = event.data
  void (async () => {
    try {
      const shiki = await getHighlighter()
      if (lang !== "ansi") {
        const loader = languages[lang as keyof typeof languages]
        if (!loader) {
          scope.postMessage({ id })
          return
        }
        if (!shiki.getLoadedLanguages().includes(lang)) {
          await shiki.loadLanguage(loader)
        }
      }
      const grammars = shiki.getLoadedLanguages().length
      const from = event.data.grammars === grammars ? (event.data.from ?? 0) : 0
      const raw = tokenize(shiki, code, lang, from, grammars)
      const tokens: Tok[][] = raw.map((line) =>
        line.map((tok) => {
          const out: Tok = { c: tok.content }
          if (tok.color) out.k = tok.color
          if (tok.fontStyle && tok.fontStyle > 0) out.f = tok.fontStyle
          return out
        })
      )
      scope.postMessage({ id, tokens, from, grammars })
    } catch (err) {
      scope.postMessage({ id, error: err instanceof Error ? err.message : "failed" })
    }
  })()
}
