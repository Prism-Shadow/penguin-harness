import type { HighlighterCore, ThemeRegistration } from "shiki/core"

const workerTheme: ThemeRegistration = {
  name: "penguin",
  type: "light",
  fg: "var(--code-foreground)",
  bg: "var(--code)",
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

type LangKey = keyof typeof languages

let highlighter: Promise<HighlighterCore> | undefined

function getHighlighter() {
  highlighter ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
    createHighlighterCore({
      themes: [workerTheme],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })
  )
  return highlighter
}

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

type Req = { id: number; code: string; lang: string }
type Tok = { c: string; k?: string; f?: number }
type Res = { id: number; tokens?: Tok[][]; error?: string }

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
        const loader = languages[lang as LangKey]
        if (!loader) {
          scope.postMessage({ id })
          return
        }
        if (!shiki.getLoadedLanguages().includes(lang)) {
          await shiki.loadLanguage(loader)
        }
      }
      const options = {
        lang,
        theme: "penguin",
        tokenizeTimeLimit: TIME_LIMIT_MS,
        tokenizeMaxLineLength: LINE_LIMIT,
      }
      const raw =
        lang === "ansi"
          ? code.split("\n").flatMap((line) => shiki.codeToTokens(line, options).tokens)
          : shiki.codeToTokens(code, options).tokens
      const tokens: Tok[][] = raw.map((line) =>
        line.map((tok) => {
          const out: Tok = { c: tok.content }
          if (tok.color) out.k = tok.color
          if (tok.fontStyle && tok.fontStyle > 0) out.f = tok.fontStyle
          return out
        })
      )
      scope.postMessage({ id, tokens })
    } catch (err) {
      scope.postMessage({ id, error: err instanceof Error ? err.message : "failed" })
    }
  })()
}

export {}
