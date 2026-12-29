import * as React from "react"
import { Link } from "react-router"
import { Alert, AlertDescription, AlertTitle, Kbd, KbdGroup, cn, kitStrings } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { Palette } from "../pages/colors"
import { DesignIndex } from "./design-index"
import { FullRules } from "./full-rules"
import { Glossary } from "./glossary-view"
import { PlaybackSpeed, SpringCurves, SpringRace } from "./motion-viz"
import { SizesNote } from "./sizes"
import { ComponentPreview } from "./component-preview"
import { useScrollFocusable } from "./scroll-focus"
import { Anatomy, Do, DoDont, Dont, Guidelines, Hero, PatternCode } from "./pattern-template"
import { slugText } from "./slug"
import { usePrefs } from "./prefs"
import { fillIn } from "./repository"

/**
 * The section headings every component page shares, in Chinese. Until the bodies are translated, a
 * Chinese reader of a component page still gets its outline in Chinese; the id (and so every
 * anchor link) stays the English slug from the build.
 */
const sectionZh: Record<string, string> = {
  Installation: "安装",
  Usage: "用法",
  Composition: "组合",
  Examples: "示例",
  Accessibility: "无障碍",
  "API Reference": "API 参考",
}

/** The text of a heading's children, inline code and links included. */
function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

function heading(level: 2 | 3) {
  const Tag = `h${level}` as const
  return function Heading({ children, className, id: givenId, ...props }: React.ComponentProps<"h2">) {
    // MDX headings arrive with a unique id from the build (vite.config.ts, src/site/slug.ts).
    const { lang } = usePrefs()
    const text = textOf(children)
    const id = givenId ?? slugText(text)
    const zh = lang === "zh" && level === 2 ? sectionZh[text] : undefined
    return (
      <Tag
        id={id}
        data-toc={level}
        // Inside an English body (lang="en"), a translated heading says it is Chinese.
        lang={zh ? "zh-CN" : undefined}
        className={cn(level === 2 ? "kit-h2" : "kit-h3", className)}
        {...props}
      >
        {zh ?? children}
      </Tag>
    )
  }
}

function Pre({ children, ...props }: React.ComponentProps<"pre"> & { "data-title"?: string; "data-numbers"?: string }) {
  const child = React.Children.only(children) as React.ReactElement<{ className?: string; children?: string }>
  const lang = /language-(\w+)/.exec(child.props.className ?? "")?.[1] ?? "tsx"
  // A prompt to paste into an agent names this site by its absolute URL ({{origin}} in the fence):
  // an agent outside the browser cannot resolve a bare /skills.md.
  const code = fillIn(String(child.props.children ?? ""), `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}`)
  return <CodeView code={code} lang={lang} title={props["data-title"]} numbered={props["data-numbers"] === "off" ? false : undefined} className="my-4" />
}

function Anchor({ href = "", children, ...props }: React.ComponentProps<"a">) {
  if (href.startsWith("/")) {
    return (
      <Link to={href} className="kit-link" {...props}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} className="kit-link" target="_blank" rel="noreferrer" {...props}>
      {children}
    </a>
  )
}

function Passthrough({ children }: { children?: React.ReactNode }) {
  return <>{children}</>
}

function Callout({ children, title }: { children?: React.ReactNode; title?: string; icon?: React.ReactNode }) {
  return (
    // ui.shadcn.com's docs callout: 12px by 16px inside the code well's 18px corners, the text in
    // ink at 80%. The kit Alert's neutral hairline and card fill stay (DESIGN.md: no tinted notes).
    <Alert className="my-6 rounded-2xl px-4 py-3">
      {title ? <AlertTitle>{title}</AlertTitle> : null}
      {/* text-pretty, not the kit's text-balance: balancing a long callout at 390 leaves a wide
          empty strip on the right of every line. */}
      <AlertDescription className="text-foreground/80 text-pretty">{children}</AlertDescription>
    </Alert>
  )
}

function Steps({ children }: { children?: React.ReactNode; className?: string }) {
  return <div className="kit-steps">{children}</div>
}

function Step({ children }: { children?: React.ReactNode }) {
  return <h3 className="kit-step">{children}</h3>
}

/**
 * A docs table. One with three or more columns stacks on a phone: each row becomes a block and
 * each cell is labelled with its column's header (data-label, read from the header row), so the
 * third column (often the answer, "Write instead") is never off-screen behind a sideways scroll.
 */
function Table(props: React.ComponentProps<"table">) {
  const ref = useScrollFocusable<HTMLDivElement>()
  const [stack, setStack] = React.useState(false)
  const [rows, setRows] = React.useState(false)
  React.useLayoutEffect(() => {
    const table = ref.current?.querySelector("table")
    if (!table) return
    const labels = [...table.querySelectorAll("thead th")].map((th) => th.textContent ?? "")
    setStack(labels.length >= 3)
    // Four or more columns with prose in them (DESIGN.md's Color and Springs tables) do not fit the
    // 640px column: at every width each row becomes a record, its first cell the title and the rest
    // labelled lines, so the last column (the "Use", the reason) is never behind a sideways scroll.
    // Records when two or more columns hold prose (the Color table); a table of numbers with one
    // prose column (Springs) stays a table.
    const cells = [...table.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((td) => (td.textContent ?? "").length))
    const prose = labels.filter((_, i) => i > 0 && cells.some((r) => (r[i] ?? 0) > 30)).length
    // Every four-column table with a Description column (an API table) is a record list too, so
    // one page never mixes the two layouts and no description hides behind a sideways scroll.
    const described = labels.some((l) => /^(description|说明|描述)$/i.test(l.trim()))
    setRows(labels.length >= 4 && (described || prose >= 2))
    // A cell holding a long line of code (a Radix habit and its Base UI spelling) lets that code
    // wrap, so the columns beside it stay on screen instead of being pushed off to the right.
    for (const td of table.querySelectorAll("tbody td"))
      td.toggleAttribute("data-long-code", [...td.querySelectorAll("code")].some((c) => (c.textContent ?? "").length > 28))
    // A cell of figures (1400, 0.9, 223ms) needs no prose width.
    // A cell where code sits in a sentence: its code breaks anywhere, like prose (app.css).
    for (const td of table.querySelectorAll("tbody td")) {
      const code = [...td.querySelectorAll("code")].reduce((n, c) => n + (c.textContent ?? "").length, 0)
      td.toggleAttribute("data-prose", code > 0 && (td.textContent ?? "").trim().length > code + 8)
    }
    for (const td of table.querySelectorAll("tbody td"))
      td.toggleAttribute("data-num", /^[\d.,\s/–ms%·×+-]+$/.test((td.textContent ?? "").trim()))
    for (const row of table.querySelectorAll("tbody tr"))
      [...row.children].forEach((cell, i) => labels[i] && cell.setAttribute("data-label", labels[i]))
  }, [ref, props.children])
  return (
    <div ref={ref} className="kit-table-wrap" data-stack={stack || undefined} data-rows={rows || undefined}>
      <table {...props} />
    </div>
  )
}

/**
 * Where the kit's strings are listed. The full key / en / zh table (some 230 rows) is a copy table,
 * so it lives in the page's Markdown for agents (scripts/lib/agent-docs.mjs expands
 * <KitStringsTable /> there), not on the page (DESIGN.md R13).
 */
function KitStringsTable() {
  const { lang } = usePrefs()
  const n = Object.keys(kitStrings.en).length
  const md = lang === "zh" ? "/docs/i18n.zh.md" : "/docs/i18n.md"
  return lang === "zh" ? (
    <p>
      全部 {n} 个条目及其中英文见 <a href={md} className="kit-link">i18n.zh.md</a>，与 <code>kitStrings</code> 一致。
    </p>
  ) : (
    <p>
      All {n} keys, with their English and Chinese text, are in <a href={md} className="kit-link">i18n.md</a>, read from{" "}
      <code>kitStrings</code>.
    </p>
  )
}

export const mdxComponents = {
  KitStringsTable,
  DesignIndex,
  FullRules,
  Palette,
  PlaybackSpeed,
  SpringCurves,
  Glossary,
  SpringRace,
  SizesNote,
  h2: heading(2),
  h3: heading(3),
  pre: Pre,
  a: Anchor,
  table: Table,
  ComponentPreview,
  Callout,
  Steps,
  Step,
  CodeTabs: Passthrough,
  TabsList: () => null,
  TabsTrigger: () => null,
  TabsContent: Passthrough,
  ComponentSource: () => null,
  Link: Anchor,
  Hero,
  Anatomy,
  Guidelines,
  DoDont,
  PatternCode,
  Do,
  Dont,
  Kbd,
  KbdGroup,
  Image: ({ src, alt = "", className }: { src?: string; alt?: string; className?: string; width?: number; height?: number }) => (
    <img src={src} alt={alt} className={cn("my-6 rounded-xl border", className)} loading="lazy" />
  ),
}
