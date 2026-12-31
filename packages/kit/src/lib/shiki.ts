// What the page and the worker colour code with. Types only at the top: shiki's core and its regex
// engine load in getHighlighter, so an app pays nothing for them until its first code block, whose
// plain lines stand in the same box until then.
import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from "shiki/core"

// Add the languages you need. Each one loads the first time it is used.
export const languages: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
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

// The kit's syntax theme. Its colours are CSS variables from tokens.css (`--code-keyword`,
// `--code-string`…), so one theme serves light and dark and follows a theme's tokens: keywords
// ink at 600, strings glacier, tags teal, constants violet, comments muted, and red only for a
// diff's deleted lines.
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

let highlighter: Promise<HighlighterCore> | undefined

export function getHighlighter() {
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
