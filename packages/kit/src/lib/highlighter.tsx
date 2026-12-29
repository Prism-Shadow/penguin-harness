import * as React from "react"
import type { GrammarState } from "shiki/core"
import { beginsWith } from "./begins-with"
import { getHighlighter, languages } from "./shiki"

export { penguinCodeTheme } from "./shiki"

const aliases: Record<string, keyof typeof languages> = {
  js: "javascript",
  md: "markdown",
  py: "python",
  sh: "bash",
  shell: "bash",
  shellscript: "bash",
  ts: "typescript",
  yml: "yaml",
  zsh: "bash",
}

function getLanguage(language: string) {
  const name = language.toLowerCase()

  if (name === "ansi") return name
  if (name in languages) return name as keyof typeof languages
  return aliases[name] ?? null
}

// shiki's FontStyle flags: 1 italic, 2 bold.
const FACES = [undefined, "italic", "font-semibold", "font-semibold italic"]
const face = (style = 0) => FACES[Math.max(0, style) & 3]

// Loads a language and returns a highlighter for it, or null for a language
// that is not listed.
export async function loadHighlighter(language: string) {
  const lang = getLanguage(language)

  if (!lang) {
    return null
  }

  const shiki = await getHighlighter()

  if (lang !== "ansi" && !shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(languages[lang])
  }

  return {
    // Returns the raw tokens of each line (content, colour as a CSS variable,
    // and shiki's font-style flags: 1 italic, 2 bold), for a surface that
    // places them itself (a diff's changed words, an editor's decorations).
    tokenize(code: string): { content: string; color?: string; fontStyle?: number }[][] {
      if (lang === "ansi") {
        return code.split("\n").flatMap(
          (line) => shiki.codeToTokens(line, { lang, theme: "penguin" }).tokens
        )
      }
      return shiki.codeToTokens(code, { lang, theme: "penguin" }).tokens
    },
    // Returns one React node per line, and the grammar state after the last
    // line. Pass that state back to continue where the code left off.
    highlight(code: string, state?: GrammarState) {
      const tokenize = (text: string) =>
        shiki.codeToTokens(text, {
          lang,
          theme: "penguin",
          grammarState: state,
        }).tokens

      // ANSI has no grammar state, so each line is tokenized on its own and
      // gets the same colors whether it arrives in one piece or streams.
      const tokens =
        lang === "ansi"
          ? code.split("\n").flatMap((line) => tokenize(line))
          : tokenize(code)

      return {
        lines: tokens.map((line) =>
          line.map((token, index) => (
            <span
              key={index}
              style={{ color: token.color }}
              className={face(token.fontStyle)}
            >
              {token.content}
            </span>
          ))
        ),
        state: shiki.getLastGrammarState(tokens),
      }
    },
  }
}

// Returns one React node per line, or null for a language that is not listed.
export async function highlightCode(code: string, language: string) {
  const highlighter = await loadHighlighter(language)

  return highlighter ? highlighter.highlight(code).lines : null
}

type WorkerTok = { c: string; k?: string; f?: number }
type WorkerRes = { id: number; tokens?: WorkerTok[][]; from?: number; grammars?: number; error?: string }

const HIGHLIGHT_CACHE_LIMIT = 512
const highlightedCache = new Map<string, React.ReactNode[]>()

// Long codes hashed lately: one still being written goes on from its last hash.
const hashed: { code: string; h: number }[] = []
const LONG_CODE = 2000

function hashCode(s: string): string {
  const at = s.length < LONG_CODE ? -1 : hashed.findIndex(({ code }) => beginsWith(s, code))
  let h = hashed[at]?.h ?? 2166136261
  for (let i = hashed[at]?.code.length ?? 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  if (s.length >= LONG_CODE) {
    if (at >= 0) hashed.splice(at, 1)
    hashed.unshift({ code: s, h })
    if (hashed.length > 8) hashed.pop()
  }
  return `${s.length}:${(h >>> 0).toString(36)}`
}

export function resolveHighlightLanguage(language: string): string | null {
  return getLanguage(language)
}

export function highlightCacheKey(lang: string, code: string): string {
  return `${lang}\0${hashCode(code)}\0${code.slice(0, 32)}\0${code.slice(-32)}`
}

export function getCachedHighlight(key: string): React.ReactNode[] | undefined {
  const hit = highlightedCache.get(key)
  if (hit !== undefined) {
    highlightedCache.delete(key)
    highlightedCache.set(key, hit)
  }
  return hit
}

function setCachedHighlight(key: string, lines: React.ReactNode[]) {
  if (highlightedCache.size >= HIGHLIGHT_CACHE_LIMIT) {
    const oldest = highlightedCache.keys().next().value
    if (oldest !== undefined) highlightedCache.delete(oldest)
  }
  highlightedCache.set(key, lines)
}

// A code and its coloured lines.
export interface ColouredCode {
  lang: string
  code: string
  lines: React.ReactNode[]
  // The worker's grammars they were coloured with (highlight.worker.ts), none for the page's own.
  grammars?: number
}

const RECENT_LIMIT = 24
// The newest coloured text of each block drawn lately, newest first. A block still being written
// goes on from its own, also in a view that mounts again.
const recent: ColouredCode[] = []

// The longest coloured text that `code` goes on from.
export function colouredStart(lang: string, code: string): ColouredCode | undefined {
  let best: ColouredCode | undefined
  for (const entry of recent) {
    if (entry.lang !== lang || entry.code.length <= (best?.code.length ?? 0)) continue
    if (beginsWith(code, entry.code)) best = entry
  }
  return best
}

function noteColoured(entry: ColouredCode) {
  const outgrown = colouredStart(entry.lang, entry.code)
  if (outgrown) recent.splice(recent.indexOf(outgrown), 1)
  recent.unshift(entry)
  if (recent.length > RECENT_LIMIT) recent.pop()
}

function renderWorkerTokens(tokens: WorkerTok[][]): React.ReactNode[] {
  return tokens.map((line) =>
    line.map((token, index) => (
      <span
        key={index}
        style={token.k ? { color: token.k } : undefined}
        className={face(token.f)}
      >
        {token.c}
      </span>
    ))
  )
}

let worker: Worker | null = null
let workerFailed = false
let nextWorkerId = 1
const pendingWorker = new Map<number, (answer: WorkerRes | null) => void>()

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null
  if (worker) return worker
  try {
    worker = new Worker(new URL("./highlight.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<WorkerRes>) => {
      const { id } = event.data
      const resolve = pendingWorker.get(id)
      if (!resolve) return
      pendingWorker.delete(id)
      resolve(event.data)
    }
    worker.onerror = () => {
      workerFailed = true
      worker?.terminate()
      worker = null
      for (const resolve of pendingWorker.values()) resolve(null)
      pendingWorker.clear()
    }
    return worker
  } catch {
    workerFailed = true
    return null
  }
}

export async function highlightCodeOffThread(code: string, language: string): Promise<React.ReactNode[] | null> {
  const lang = getLanguage(language)
  if (!lang) return null
  const key = highlightCacheKey(lang, code)
  const hit = getCachedHighlight(key)
  if (hit) return hit

  // All but the last line of the text this one goes on from can stay as they are: the worker answers
  // for what follows them, or for every line when it has learned a language since.
  const start = colouredStart(lang, code)
  const kept = start?.lines.slice(0, -1) ?? []
  const w = getWorker()
  if (w) {
    const answer = await new Promise<WorkerRes | null>((resolve) => {
      const id = nextWorkerId++
      pendingWorker.set(id, resolve)
      w.postMessage({ id, code, lang, from: kept.length, grammars: start?.grammars })
    })
    if (answer?.tokens) {
      const lines = kept.slice(0, answer.from).concat(renderWorkerTokens(answer.tokens))
      setCachedHighlight(key, lines)
      noteColoured({ lang, code, lines, grammars: answer.grammars })
      return lines
    }
  }

  const lines = await highlightCode(code, lang)
  if (lines) {
    setCachedHighlight(key, lines)
    noteColoured({ lang, code, lines })
  }
  return lines
}
