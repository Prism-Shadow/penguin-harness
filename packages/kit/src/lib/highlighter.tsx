import * as React from "react"
// Types only: shiki's core and regex engine are imported inside getHighlighter, so an app pays
// nothing for highlighting until the first code block asks for it. Until then a code surface
// shows its plain lines in the same monospace box, and the colours arrive without a layout shift.
import type { GrammarState, HighlighterCore, ThemeRegistration } from "shiki/core"

import { beginsWith } from "./begins-with"

// Add the languages you need. Each one loads the first time it is used.
const languages = {
  bash: () => import("shiki/langs/shellscript.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
}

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

/**
 * The kit's syntax theme. Its colours are CSS variables from tokens.css (`--code-keyword`,
 * `--code-string`…), so one theme serves light and dark and follows a theme's tokens: keywords
 * ink at 600, strings glacier, tags teal, constants violet, comments muted, and red only for a
 * diff's deleted lines.
 */
export const penguinCodeTheme: ThemeRegistration = {
  name: "penguin",
  type: "light",
  fg: "var(--code-foreground)",
  bg: "var(--code)",
  // ANSI output (terminal logs) maps onto the same roles: red is a failure, green a pass.
  colors: Object.fromEntries(
    (
      [
        ["Black", "var(--code-foreground)"],
        ["Red", "var(--code-deleted)"],
        ["Green", "var(--code-inserted)"],
        ["Yellow", "var(--code-warning)"],
        ["Blue", "var(--code-string)"],
        ["Magenta", "var(--code-constant)"],
        ["Cyan", "var(--code-tag)"],
        ["White", "var(--code-comment)"],
      ] as const
    ).flatMap(([name, color]) => [
      [`terminal.ansi${name}`, color],
      [`terminal.ansiBright${name}`, color],
    ])
  ),
  settings: [
    { settings: { foreground: "var(--code-foreground)" } },
    {
      scope: ["comment", "punctuation.definition.comment", "string.comment"],
      settings: { foreground: "var(--code-comment)" },
    },
    {
      scope: [
        "keyword",
        "storage",
        "storage.type",
        "storage.modifier",
        "keyword.operator.new",
        "keyword.operator.expression",
        "keyword.operator.logical.python",
        "variable.language",
      ],
      settings: { foreground: "var(--code-keyword)", fontStyle: "bold" },
    },
    {
      scope: ["keyword.operator", "punctuation"],
      settings: { foreground: "var(--code-foreground)", fontStyle: "" },
    },
    {
      scope: [
        "string",
        "string.quoted",
        "string.template",
        "punctuation.definition.string",
        "markup.inline.raw",
        "string.unquoted.plain",
      ],
      settings: { foreground: "var(--code-string)" },
    },
    {
      scope: [
        "entity.name.tag",
        "support.class.component",
        "punctuation.definition.tag",
        "entity.name.type",
        "support.type",
        "entity.name.class",
        "support.class",
        "markup.heading",
      ],
      settings: { foreground: "var(--code-tag)" },
    },
    {
      scope: [
        "constant",
        "constant.numeric",
        "constant.language",
        "support.constant",
        "entity.other.attribute-name",
        "support.type.property-name",
        "meta.object-literal.key",
        "variable.other.enummember",
      ],
      settings: { foreground: "var(--code-constant)" },
    },
    { scope: ["markup.inserted", "meta.diff.header.to-file"], settings: { foreground: "var(--code-inserted)" } },
    { scope: ["markup.deleted", "meta.diff.header.from-file"], settings: { foreground: "var(--code-deleted)" } },
    { scope: ["markup.bold"], settings: { fontStyle: "bold" } },
    { scope: ["markup.italic"], settings: { fontStyle: "italic" } },
  ],
}

// shiki's FontStyle flags: 1 italic, 2 bold.
let highlighter: Promise<HighlighterCore> | undefined

function getHighlighter() {
  highlighter ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
    createHighlighterCore({
      themes: [penguinCodeTheme],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })
  )

  return highlighter
}

function getLanguage(language: string) {
  const name = language.toLowerCase()

  if (name === "ansi") {
    return name
  }

  if (name in languages) {
    return name as keyof typeof languages
  }

  return aliases[name] ?? null
}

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
              className={
                token.fontStyle && token.fontStyle > 0
                  ? [
                      token.fontStyle & 2 ? "font-semibold" : "",
                      token.fontStyle & 1 ? "italic" : "",
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  : undefined
              }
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

/** A code and its coloured lines. */
export interface ColouredCode {
  lang: string
  code: string
  lines: React.ReactNode[]
  /** The worker's grammars they were coloured with (highlight.worker.ts), none for the page's own. */
  grammars?: number
}

const RECENT_LIMIT = 24
// The newest coloured text of each block drawn lately, newest first. A block still being written
// goes on from its own, also in a view that mounts again.
const recent: ColouredCode[] = []

/** The longest coloured text that `code` goes on from. */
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
        className={
          token.f
            ? token.f === 3
              ? "font-semibold italic"
              : token.f & 2
                ? "font-semibold"
                : token.f & 1
                  ? "italic"
                  : undefined
            : undefined
        }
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
