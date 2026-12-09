import * as React from "react"
// Types only: shiki's core and regex engine are imported inside getHighlighter, so an app pays
// nothing for highlighting until the first code block asks for it. Until then a code surface
// shows its plain lines in the same monospace box, and the colours arrive without a layout shift.
import type { GrammarState, HighlighterCore, ThemeRegistration } from "shiki/core"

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
