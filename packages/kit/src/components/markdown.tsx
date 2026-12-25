"use client"

import { CheckIcon } from "lucide-react"
import * as React from "react"
import ReactMarkdown, { defaultUrlTransform, type Components, type ExtraProps, type Options } from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import { cjkFriendlyExtension } from "micromark-extension-cjk-friendly"
import { type VariantProps } from "class-variance-authority"
import { useHighlightedCode } from "../hooks/use-highlighted-code"
import { beginsWith } from "../lib/begins-with"
import { keepPictureSize, pictureAhead, pictureSize, placeOf, sizeOf, type PictureSize } from "../lib/picture-size"
import { useNearViewport } from "../lib/scroll"
import { cn } from "../lib/utils"

import {
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
} from "./citation"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLines,
  CodeBlockTitle,
} from "./code-block"
import { useKitStrings } from "./kit-provider"
import { MathFormula } from "./math-formula"
import { Mermaid, mermaidAhead } from "./mermaid"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table"
import { Typography, typographyVariants } from "./typography"

type PluginList = NonNullable<Options["remarkPlugins"]>
type RehypePluginList = NonNullable<Options["rehypePlugins"]>

/** What to show after a paragraph or list item, given the hrefs of the links in it; null for nothing. */
type MarkdownBlockTrailer = (hrefs: string[]) => React.ReactNode

/** Use a host grammar when offsets and references must address the complete document. */
interface MarkdownPipeline {
  /** Default host elements, overridden by a provider or a particular document. */
  components?: Components
  remarkPlugins: PluginList
  rehypePlugins: RehypePluginList
  streamingRehypePlugins: RehypePluginList
  /** Split streaming replies into independently memoized blocks. */
  splitBlocks?: boolean
}

type MarkdownFence = (language: string, code: string, streaming: boolean) => React.ReactNode

/** Blocks `from` up to, not including, `to`. */
interface MarkdownLeftOut {
  from: number
  to: number
  node: React.ReactNode
}

interface MarkdownOptions {
  /**
   * Replaces the base grammar (remark plugins, rehype plugins, components). Provider plugins still
   * extend it, and the kit's typesetting pass (a code chip kept with its punctuation) still runs
   * after the pipeline's rehype plugins.
   */
  pipeline?: MarkdownPipeline
  /** Return undefined to use the kit's renderer for a fenced block. */
  renderFence?: MarkdownFence
  /** Element overrides, merged over the kit's (`pre`, `code`, `a`, `table`…). Keep the object stable. */
  components?: Components
  /** Remark plugins added after the kit's (GFM, CJK-friendly emphasis, `$$` math). */
  remarkPlugins?: PluginList
  /** Rehype plugins. */
  rehypePlugins?: RehypePluginList
  /** Per-block rehype plugins given the block's `[start, end)` char offsets in source. */
  blockRehypePlugins?: (start: number, end: number) => RehypePluginList | undefined
  /**
   * Draws a long text in part: given its blocks as `[start, end)` offsets, the runs of them to leave
   * out for now, in order, each with what stands in its place.
   */
  leftOut?: (blocks: readonly (readonly [number, number])[]) => readonly MarkdownLeftOut[]
  /** Filled in with how many elements each block has at the top level, by its index. */
  blockRoots?: React.RefObject<number[]>
  /** Sources the text cites: `[1]` and the footnote `[^1]` become a Citation for `citations[0]`. */
  citations?: CitationItem[]
  /**
   * Something to show directly below a paragraph or list item, chosen from the links inside it
   * (a file preview under the paragraph that links the file). Asked only once the block has settled.
   */
  blockTrailer?: MarkdownBlockTrailer
}

const MarkdownOptionsContext = React.createContext<MarkdownOptions>({})

/** Hands Markdown options to every `Markdown` below it, for Markdown drawn deep inside other parts. */
function MarkdownProvider({ children, ...options }: MarkdownOptions & { children?: React.ReactNode }) {
  const parent = React.useContext(MarkdownOptionsContext)
  const { components, remarkPlugins, rehypePlugins, citations, blockTrailer, pipeline, renderFence } = options
  const value = React.useMemo(
    () => ({
      ...parent,
      ...(pipeline && { pipeline }),
      ...(renderFence && { renderFence }),
      ...(components && { components: { ...parent.components, ...components } }),
      ...(remarkPlugins && { remarkPlugins: [...(parent.remarkPlugins ?? []), ...remarkPlugins] }),
      ...(rehypePlugins && { rehypePlugins: [...(parent.rehypePlugins ?? []), ...rehypePlugins] }),
      ...(citations && { citations }),
      ...(blockTrailer && { blockTrailer }),
    }),
    [parent, components, remarkPlugins, rehypePlugins, citations, blockTrailer, pipeline, renderFence]
  )
  return <MarkdownOptionsContext.Provider value={value}>{children}</MarkdownOptionsContext.Provider>
}

/** remark plugin: emphasis that closes next to CJK punctuation (`**粗体（注）**后面`). */
function remarkCjkFriendly(this: unknown) {
  const data = (this as { data(): { micromarkExtensions?: unknown[] } }).data()
  ;(data.micromarkExtensions ??= []).push(cjkFriendlyExtension())
}

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  data?: { hName?: string; hProperties?: Record<string, unknown> }
  position?: { end: { line: number; column: number; offset?: number } }
}

/** remark plugin: `[1]` in running text becomes a citation marker (a `sup` the `sup` adapter reads). */
function remarkCitationMarkers() {
  const walk = (node: MdNode) => {
    if (!node.children) return
    if (node.type === "link" || node.type === "linkReference" || node.type === "inlineCode" || node.type === "code") return
    const out: MdNode[] = []
    for (const child of node.children) {
      if (child.type !== "text" || !child.value || !/\[\d{1,3}\]/.test(child.value)) {
        walk(child)
        out.push(child)
        continue
      }
      const parts = child.value.split(/(\[\d{1,3}\])/)
      for (const part of parts) {
        const match = /^\[(\d{1,3})\]$/.exec(part)
        if (match) {
          out.push({
            type: "citationMarker",
            data: { hName: "sup", hProperties: { "data-citation": match[1] } },
            children: [{ type: "text", value: match[1] }],
          })
        } else if (part) {
          out.push({ type: "text", value: part })
        }
      }
    }
    node.children = out
  }
  return (tree: MdNode) => walk(tree)
}

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/**
 * rehype plugin: a code chip and the punctuation around it travel together (one nowrap run), so a
 * line never opens with `。` or `.` left behind by the chip, nor ends on a `（` or `(` before it.
 */
function rehypePunctAfterCode() {
  const OPEN = /[（「『“‘(\[]$/
  const CLOSE = /^[。，；：！？、」』）”’.,;:!?)\]]/
  const isPair = (n?: HastNode) =>
    n?.type === "element" &&
    n.tagName === "span" &&
    (n.properties?.className as string[] | undefined)?.includes("pk-markdown-code-punct")
  const walk = (node: HastNode) => {
    if (!node.children || node.tagName === "pre") return
    const out: HastNode[] = []
    for (const child of node.children) {
      const prev = out[out.length - 1]
      if (child.type === "element" && child.tagName === "code" && prev?.type === "text" && OPEN.test(prev.value ?? "")) {
        // An opening mark stays with the chip after it, so a line never ends on 「（」.
        const v = prev.value!
        out.pop()
        if (v.length > 1) out.push({ type: "text", value: v.slice(0, -1) })
        out.push({
          type: "element",
          tagName: "span",
          properties: { className: ["pk-markdown-code-punct"] },
          children: [{ type: "text", value: v.slice(-1) }, child],
        })
      } else if (
        child.type === "text" &&
        CLOSE.test(child.value ?? "") &&
        ((prev?.type === "element" && prev.tagName === "code") || (isPair(prev) && prev!.children!.at(-1)?.tagName === "code"))
      ) {
        // A closing mark stays with the chip before it, so a line never opens with 「。」.
        if (isPair(prev)) prev!.children!.push({ type: "text", value: child.value![0] })
        else {
          out.pop()
          out.push({
            type: "element",
            tagName: "span",
            properties: { className: ["pk-markdown-code-punct"] },
            children: [prev!, { type: "text", value: child.value![0] }],
          })
        }
        if (child.value!.length > 1) out.push({ type: "text", value: child.value!.slice(1) })
      } else {
        walk(child)
        out.push(child)
      }
    }
    node.children = out
  }
  return (tree: HastNode) => walk(tree)
}

const BASE_REHYPE_PLUGINS: RehypePluginList = [rehypePunctAfterCode]

const BASE_REMARK_PLUGINS: PluginList = [
  remarkGfm,
  remarkCjkFriendly,
  // `$$…$$` only: a lone `$` is a price far more often than math.
  [remarkMath, { singleDollarTextMath: false }],
]

interface BlockState {
  renderFence?: MarkdownFence
  /** This block is the end of a message that is still arriving. */
  streaming: boolean
  citations?: CitationItem[]
  blockTrailer?: MarkdownBlockTrailer
}

const BlockContext = React.createContext<BlockState>({ streaming: false })

/** The plain text of a react-markdown child list. */
function textOf(children: unknown): string {
  if (typeof children === "string") return children
  if (typeof children === "number") return String(children)
  if (Array.isArray(children)) return children.map(textOf).join("")
  if (React.isValidElement(children)) return textOf((children.props as { children?: unknown }).children)
  return ""
}

function MarkdownCode({
  code,
  language,
  complete,
}: {
  code: string
  language: string
  complete: boolean
}) {
  const [blockRef, near] = useNearViewport<HTMLDivElement>()
  const lines = useHighlightedCode(code, language, near)
  return (
    <CodeBlock ref={blockRef} data-language={language || undefined}>
      <CodeBlockHeader>
        <CodeBlockTitle>{language || "text"}</CodeBlockTitle>
        <CodeBlockActions>
          {/* Copying half a block is never what the reader wants. */}
          <CodeBlockCopyButton value={code} disabled={!complete} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        <CodeBlockLines lines={lines} />
      </CodeBlockContent>
    </CodeBlock>
  )
}

/** Fenced code: a CodeBlock, a Mermaid diagram, or a display formula. */
function MarkdownPre({ children }: React.ComponentProps<"pre"> & ExtraProps) {
  const { streaming, renderFence } = React.useContext(BlockContext)
  if (!React.isValidElement(children)) return <pre>{children}</pre>
  const props = children.props as { className?: string; children?: unknown }
  const language = /language-([\w+#.-]+)/.exec(props.className ?? "")?.[1] ?? ""
  const code = textOf(props.children).replace(/\n$/, "")
  const custom = renderFence?.(language, code, streaming)
  if (custom !== undefined) return <>{custom}</>
  if (language === "math") {
    return streaming ? (
      <MarkdownCode code={code} language="" complete={false} />
    ) : (
      <MathFormula variant="block">{code}</MathFormula>
    )
  }
  // A diagram is drawn once its block has settled; while it streams, its source shows.
  if (language === "mermaid" && !streaming) return <Mermaid>{code}</Mermaid>
  return <MarkdownCode code={code} language={language} complete={!streaming} />
}

/** A flowing code span's words, each moving whole (see InlineCode in typography.tsx). */
function codeWords(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    part === "" ? null : /^\s+$/.test(part) ? part : (
      <span key={i} data-code-word="">
        {part}
      </span>
    )
  )
}

function MarkdownInlineCode({ className, children, node: _node, ...props }: React.ComponentProps<"code"> & ExtraProps) {
  const { streaming } = React.useContext(BlockContext)
  if (!streaming && className?.includes("math-inline")) return <MathFormula>{textOf(children)}</MathFormula>
  // A span with a space in it (a command, a phrase) flows with the sentence; a token stays whole.
  const wrap = typeof children === "string" && /\s/.test(children.trim())
  return (
    <code className={className} data-wrap={wrap || undefined} {...props}>
      {wrap ? codeWords(children) : children}
    </code>
  )
}

function MarkdownLink({ node: _node, href, children, ...props }: React.ComponentProps<"a"> & ExtraProps) {
  // A link to another site opens in a new tab, with no handle back to this one.
  const external = !!href && /^https?:\/\//i.test(href)
  return (
    <a href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined} {...props}>
      {children}
    </a>
  )
}

/** A source an answer cites. Markdown takes a list of these as `citations`. */
interface CitationItem {
  url: string
  title?: string
  /** An excerpt from the source, one or two lines. */
  summary?: string
}

function MarkdownCitation({ index, item }: { index: string; item: CitationItem }) {
  return (
    <Citation index={Number(index)} href={item.url}>
      <CitationTrigger />
      <CitationContent>
        <CitationSource />
        {item.title && <CitationTitle>{item.title}</CitationTitle>}
        {item.summary && <CitationDescription>{item.summary}</CitationDescription>}
      </CitationContent>
    </Citation>
  )
}

/** `[1]` markers and GFM footnote references (`[^1]`) that have a citation. */
function MarkdownSup({ node: _node, children, ...props }: React.ComponentProps<"sup"> & ExtraProps) {
  const { citations } = React.useContext(BlockContext)
  const marker = (props as Record<string, unknown>)["data-citation"] as string | undefined
  let index = marker
  if (index === undefined && React.isValidElement(children)) {
    const link = children.props as Record<string, unknown>
    if ("data-footnote-ref" in link) index = textOf(link.children)
  }
  const item = index ? citations?.[Number(index) - 1] : undefined
  if (index && item) return <MarkdownCitation index={index} item={item} />
  if (marker) return <>[{marker}]</>
  return <sup {...props}>{children}</sup>
}

/** The hast shape walked for a block trailer. */
interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** The hrefs of the links in a block, skipping inner blocks (a list item's own paragraphs and lists). */
function blockLinks(node: HastNode | undefined, skipInner: boolean) {
  const out: string[] = []
  const walk = (n: HastNode) => {
    for (const child of n.children ?? []) {
      if (child.type !== "element") continue
      if (skipInner && ["p", "ul", "ol"].includes(child.tagName ?? "")) continue
      const href = child.tagName === "a" ? child.properties?.href : undefined
      if (typeof href === "string" && href !== "" && !("dataFootnoteRef" in (child.properties ?? {}))) out.push(href)
      walk(child)
    }
  }
  if (node) walk(node)
  return out
}

function useTrailer(node: unknown, skipInner: boolean) {
  const { streaming, blockTrailer } = React.useContext(BlockContext)
  if (!blockTrailer || streaming) return null
  const hrefs = blockLinks(node as HastNode | undefined, skipInner)
  return hrefs.length ? blockTrailer(hrefs) : null
}

function MarkdownParagraph({ node, ...props }: React.ComponentProps<"p"> & ExtraProps) {
  const after = useTrailer(node, false)
  return (
    <>
      <p {...props} />
      {after}
    </>
  )
}

function MarkdownListItem({ node, children, ...props }: React.ComponentProps<"li"> & ExtraProps) {
  const after = useTrailer(node, true)
  return (
    <li {...props}>
      {taskText(children)}
      {after}
    </li>
  )
}

/**
 * A task item's text without the space Markdown leaves after `[ ]`: the box keeps its own 8px to
 * the text, which the space would widen by a quarter em.
 */
function taskText(children: React.ReactNode) {
  if (!Array.isArray(children)) return children
  const at = children.findIndex(
    (child) => React.isValidElement(child) && (child.props as { type?: string }).type === "checkbox"
  )
  const next = children[at + 1]
  if (at < 0 || typeof next !== "string") return children
  const out = [...children]
  out[at + 1] = next.replace(/^\s+/, "")
  return out
}

/**
 * A GFM task's checkbox, drawn with the Checkbox look but not a control: the reader cannot tick it,
 * and the browser's disabled box would read as dimmed (and alike in both states in dark). The box
 * is hidden from screen readers and the item starts with its state in words ("Done:").
 */
function MarkdownInput({ node: _node, type, checked, ...props }: React.ComponentProps<"input"> & ExtraProps) {
  const t = useKitStrings()
  if (type !== "checkbox") return <input type={type} checked={checked} {...props} />
  return (
    <>
      <span
        aria-hidden
        data-slot="markdown-task-box"
        data-checked={checked || undefined}
        className="pk-markdown-task-box"
      >
        {checked ? <CheckIcon /> : null}
      </span>
      {/* The space Markdown left after the box is moved in here (taskText), where it is read but
          takes no room. */}
      <span className="sr-only">{`${checked ? t.taskDone : t.taskToDo} `}</span>
    </>
  )
}

/** A picture that was loaded before, or ahead of its place (`markdownAhead`), has its size at once. */
function MarkdownImage({ node: _node, alt, src, ...props }: React.ComponentProps<"img"> & ExtraProps) {
  const [size, setSize] = React.useState(() => pictureSize(src))
  // Again each time a page that was drawn hidden is shown: the size may have come meanwhile.
  React.useLayoutEffect(() => setSize(pictureSize(src)), [src])
  const settle = (now: PictureSize | undefined) => {
    if (src) keepPictureSize(src, now)
    setSize(now)
  }
  return (
    <img
      alt={alt ?? ""}
      loading="lazy"
      src={src}
      {...placeOf(size)}
      onLoad={({ currentTarget }) => settle(sizeOf(currentTarget))}
      onError={() => settle(null)}
      {...props}
    />
  )
}

const KIT_COMPONENTS: Components = {
  pre: MarkdownPre,
  code: MarkdownInlineCode,
  a: MarkdownLink,
  sup: MarkdownSup,
  p: MarkdownParagraph,
  li: MarkdownListItem,
  input: MarkdownInput,
  img: MarkdownImage,
  table: ({ node: _node, ...props }) => <Table {...props} />,
  thead: ({ node: _node, ...props }) => <TableHeader {...props} />,
  tbody: ({ node: _node, ...props }) => <TableBody {...props} />,
  tr: ({ node: _node, ...props }) => <TableRow {...props} />,
  th: ({ node: _node, style, ...props }) => (
    <TableHead style={style} className="pk-markdown-table-head" {...props} />
  ),
  td: ({ node: _node, style, ...props }) => (
    <TableCell style={style} className="pk-markdown-table-cell" {...props} />
  ),
}

const BLANK_LINE = /^[ \t]*$/
const NON_BLANK_BLOCK = /[^ \t\r\n]/
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/
const REF_DEF = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*\[[^\]]+\]:/
const MULTI_LINE_DEF_END = /^[^\[]*\]:(?:[ \t]|$)/
const RAW_HTML_BLOCK = /^ {0,3}(?:<!--|<\?|<!\[CDATA\[|<![A-Za-z]|<(?:pre|script|style|textarea)(?:[ \t>]|$))/i
const CONT_INDENT = /^(?:\t| {2,})[^ \t]/
const TOP_FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*$|(~{3,}))/
const LIST_FENCE_OPEN = /^[ \t]*(?:(`{3,})[^`]*$|(~{3,}))/
const DOLLAR_MATH_OPEN = /^[ \t]*\$\$/
const BRACKET_MATH_OPEN = /^[ \t]*\\\[/

function isFenceClosingLine(line: string, char: string, minLen: number, inList: boolean): boolean {
  let i = 0
  if (inList) {
    while (i < line.length && (line[i] === " " || line[i] === "\t")) i++
  } else {
    while (i < 3 && i < line.length && line[i] === " ") i++
  }
  const start = i
  while (i < line.length && line[i] === char) i++
  if (i - start < minLen) return false
  while (i < line.length && (line[i] === " " || line[i] === "\t")) i++
  return i === line.length
}

/**
 * Where the last split stood before its last line, inside an open fence: a long code block being
 * written is split on from there.
 */
let openSplit: {
  before: string
  blocks: [number, number][]
  blockStart: number
  blockEnd: number
  inList: boolean
  fenceChar: string
  fenceLen: number
  fenceInList: boolean
} | null = null

/**
 * A top-level split of the source into blocks: paragraphs, lists, fences, tables. A message that
 * streams re-renders only its last block, so a long reply costs the same per delta as a short one.
 * Fences, `$$` / `\[...\]` display math, and CommonMark HTML type 1-5 blocks are never split; a
 * blank line followed by an indented line or the next item of a list stays in the same block. A
 * document with reference or footnote definitions (`[id]: url`, `[^1]: …`) anywhere — including
 * inside blockquotes or indented inside nested lists — is one block, since a reference can point
 * anywhere in it.
 */
function splitBlocks(source: string): [number, number][] {
  const goesOn = openSplit && beginsWith(source, openSplit.before) ? openSplit : null
  const from = goesOn?.before.length ?? 0
  const lines = source.slice(from).split("\n")
  const blocks: [number, number][] = goesOn ? [...goesOn.blocks] : []
  const stripCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line)
  let { blockStart, blockEnd, inList, fenceChar, fenceLen, fenceInList } = goesOn ?? {
    blockStart: -1,
    blockEnd: 0,
    inList: false,
    fenceChar: "",
    fenceLen: 0,
    fenceInList: false,
  }
  let closingMath: "$$" | "\\]" | null = null

  const flush = () => {
    // CommonMark blank lines consist solely of ASCII space/tab (plus line endings), never Unicode
    // spaces such as U+3000 or U+00A0 which form real paragraph content.
    if (blockStart >= 0 && blockEnd > blockStart && NON_BLANK_BLOCK.test(source.slice(blockStart, blockEnd))) {
      blocks.push([blockStart, blockEnd])
    }
    blockStart = -1
    blockEnd = 0
    inList = false
  }

  for (let i = 0, offset = from; i < lines.length; i++) {
    if (i === lines.length - 1 && fenceChar) {
      const before = source.slice(0, offset)
      openSplit = { before, blocks: [...blocks], blockStart, blockEnd, inList, fenceChar, fenceLen, fenceInList }
    }
    const line = lines[i]!
    const cleanLine = stripCr(line)
    const lineEnd = offset + line.length
    if (!fenceChar && !closingMath) {
      // Reference/footnote definitions anywhere (including inside nested lists or blockquotes)
      // and unfenced CommonMark HTML type 1-5 blocks (which react-markdown emits as bare root
      // text nodes) fall back to whole-document parsing so the DOM matches byte-for-byte.
      if (
        REF_DEF.test(cleanLine) ||
        (blockStart >= 0 && MULTI_LINE_DEF_END.test(cleanLine)) ||
        RAW_HTML_BLOCK.test(cleanLine) ||
        (offset > 0 && cleanLine.startsWith("\uFEFF"))
      ) {
        return [[0, source.length]]
      }
      if (BLANK_LINE.test(cleanLine)) {
        // Look past the blank lines: a continuation keeps the block together.
        let next = i + 1
        while (next < lines.length && BLANK_LINE.test(stripCr(lines[next]!))) next++
        const following = lines[next] !== undefined ? stripCr(lines[next]!) : undefined
        if (
          following === undefined ||
          !(CONT_INDENT.test(following) || (inList && LIST_ITEM.test(following)))
        ) {
          flush()
          offset = lineEnd + 1
          continue
        }
      } else {
        const fenceMatch = (inList ? LIST_FENCE_OPEN : TOP_FENCE_OPEN).exec(cleanLine)
        if (fenceMatch) {
          const fence = fenceMatch[1] || fenceMatch[2]!
          fenceChar = fence[0]!
          fenceLen = fence.length
          fenceInList = inList
        } else if (DOLLAR_MATH_OPEN.test(cleanLine)) {
          if (cleanLine.indexOf("$$", cleanLine.indexOf("$$") + 2) < 0) closingMath = "$$"
        } else if (BRACKET_MATH_OPEN.test(cleanLine)) {
          if (cleanLine.indexOf("\\]", cleanLine.indexOf("\\[") + 2) < 0) closingMath = "\\]"
        }
      }
    } else if (fenceChar) {
      if (isFenceClosingLine(cleanLine, fenceChar, fenceLen, fenceInList)) {
        fenceChar = ""
        fenceLen = 0
      }
    } else if (closingMath && cleanLine.includes(closingMath)) {
      closingMath = null
    }
    if (blockStart < 0) blockStart = offset
    if (cleanLine) {
      blockEnd = lineEnd
      if (LIST_ITEM.test(cleanLine)) inList = true
    }
    offset = lineEnd + 1
  }
  flush()
  return blocks
}

/** The last fence cut that was still open, and where its last line begins. */
let openFence: { source: string; from: number; line: number } | null = null

const FENCE_LINE = /^(`{3,}|~{3,})([^\n]*)\n/

/**
 * A block that is one fence and nothing else, cut short for the parser, which goes through every
 * character of a long code block each time a word is added. The code itself holds no Markdown, so
 * the parser gets one letter in its place, and `restoreCode` puts the code back before any other
 * plugin runs: the tree is the one that the whole source gives, positions included.
 */
function cutFence(source: string) {
  const [first = "", fence = "", info = ""] = FENCE_LINE.exec(source) ?? []
  if (!first || (fence[0] === "`" && info.includes("`"))) return null
  // Nothing was found in the lines before `from`: a fence being written is searched on from there.
  const { from, line } =
    openFence && beginsWith(source, openFence.source) ? openFence : { from: first.length, line: 2 }
  const rest = source.slice(from)
  // The last two end a line for the search below, not for Markdown.
  if (/[\r\0\u2028\u2029]/.test(rest) || (from === first.length && /[\r\0\u2028\u2029]/.test(first))) return null
  const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`, "m").exec(rest)
  // What follows a closed fence is Markdown again.
  if (close && close.index + close[0].length < rest.length) return null
  const lines = line + rest.split("\n").length - 1
  if (!close) openFence = { source, from: source.lastIndexOf("\n") + 1, line: lines }
  const code = source.slice(first.length, close ? from + close.index : undefined).replace(/\n$/, "")
  return code ? { short: `${first}x${close ? `\n${close[0]}` : ""}`, code, lines } : null
}

function restoreCode({ source, code, lines }: { source: string; code: string; lines: number }) {
  return (tree: MdNode, file: { value: unknown }) => {
    const node = tree.children?.[0]
    if (!node) return
    file.value = source
    node.value = code
    const at = source.lastIndexOf("\n") + 1
    const end = { line: lines, column: source.length - at + 1, offset: source.length }
    for (const { position } of [tree, node]) if (position) position.end = { ...end }
  }
}

/**
 * Closes what a half-arrived block leaves open, so it does not flash raw syntax: an unclosed `**`
 * or `` ` `` is closed, and a link whose URL is still arriving shows its text alone.
 */
function repairTail(block: string) {
  if (/^ {0,3}(`{3,}|~{3,})/m.test(block)) {
    const fences = block.match(/^ {0,3}(`{3,}|~{3,})/gm) ?? []
    if (fences.length % 2 === 1) return block
  }
  let text = block.replace(/\[([^\]\n]*)\]\([^)\s]*$/, "$1")
  const inline = text.replace(/`[^`\n]*`/g, "")
  if ((inline.match(/`/g) ?? []).length % 2 === 1) text += "`"
  if ((inline.match(/\*\*/g) ?? []).length % 2 === 1) text += "**"
  return text
}

/**
 * Assign stable React keys to streaming `[data-arrive]` spans so expiring the oldest arrival
 * unmounts only that span instead of shifting `data-arrive` and text across every surviving span.
 */
function stabilizeArrivalChildren(node: React.ReactNode): React.ReactNode {
  if (Array.isArray(node)) {
    let counts: Map<string, number> | null = null
    let changed = false
    const next = node.map((child) => {
      if (!React.isValidElement<{ "data-arrive"?: unknown; children?: React.ReactNode }>(child)) {
        return child
      }
      const arrive = child.type === "span" ? child.props["data-arrive"] : undefined
      if (typeof arrive === "string") {
        counts ??= new Map()
        const seq = counts.get(arrive) ?? 0
        counts.set(arrive, seq + 1)
        changed = true
        return React.cloneElement(child, { key: `a-${arrive}-${seq}` })
      }
      const inner = child.props.children
      if (inner === undefined) return child
      const nextInner = stabilizeArrivalChildren(inner)
      if (nextInner === inner) return child
      changed = true
      return React.cloneElement(child, { children: nextInner })
    })
    return changed ? next : node
  }
  if (!React.isValidElement<{ "data-arrive"?: unknown; children?: React.ReactNode }>(node)) {
    return node
  }
  if (node.type === "span" && typeof node.props["data-arrive"] === "string") {
    return React.cloneElement(node, { key: `a-${node.props["data-arrive"]}-0` })
  }
  const inner = node.props.children
  if (inner === undefined) return node
  const nextInner = stabilizeArrivalChildren(inner)
  return nextInner === inner ? node : React.cloneElement(node, { children: nextInner })
}

const MarkdownBlock = React.memo(function MarkdownBlock({
  source,
  streaming,
  components,
  remarkPlugins,
  rehypePlugins,
  extraRehypePlugins,
  citations,
  blockTrailer,
  renderFence,
  index,
  roots,
}: {
  renderFence?: MarkdownFence
  index: number
  roots?: React.RefObject<number[]>
  source: string
  streaming: boolean
  components: Components
  remarkPlugins: PluginList
  rehypePlugins?: RehypePluginList
  extraRehypePlugins?: RehypePluginList
  citations?: CitationItem[]
  blockTrailer?: MarkdownBlockTrailer
}) {
  const state = React.useMemo(
    () => ({ streaming, citations, blockTrailer, renderFence }),
    [streaming, citations, blockTrailer, renderFence]
  )
  const mergedRehype = React.useMemo(
    () =>
      extraRehypePlugins?.length
        ? [...(rehypePlugins ?? []), ...extraRehypePlugins]
        : rehypePlugins,
    [rehypePlugins, extraRehypePlugins]
  )
  const cut = cutFence(source)
  const content = ReactMarkdown({
    remarkPlugins: cut ? [[restoreCode, { source, code: cut.code, lines: cut.lines }], ...remarkPlugins] : remarkPlugins,
    rehypePlugins: mergedRehype,
    components,
    children: cut ? cut.short : source,
  })
  if (roots) {
    const { children } = content.props as { children?: React.ReactNode }
    roots.current[index] = React.Children.toArray(children).filter((child) => React.isValidElement(child)).length
  }
  return (
    <BlockContext.Provider value={state}>
      {extraRehypePlugins?.length ? stabilizeArrivalChildren(content) : content}
    </BlockContext.Provider>
  )
})

/**
 * Markdown rendered in the kit's reading box (Typography): GFM tables, task lists, footnotes and
 * strikethrough, CJK-friendly emphasis, fenced code in a highlighted CodeBlock, `mermaid` fences as
 * diagrams, `$$` math through KaTeX and `[1]` markers as citations. KaTeX, Mermaid and each
 * highlighting grammar load the first time they are needed.
 *
 * It is safe to stream: pass the text so far with `streaming`, and only the last block re-renders.
 * Raw HTML in the source is shown as text, never parsed.
 */
function Markdown({
  className,
  size = "default",
  children,
  streaming = false,
  components,
  remarkPlugins,
  rehypePlugins,
  blockRehypePlugins,
  leftOut,
  blockRoots,
  citations,
  blockTrailer,
  pipeline: grammar,
  renderFence,
  after,
  ...props
}: Omit<React.ComponentProps<typeof Typography>, "children"> &
  VariantProps<typeof typographyVariants> &
  MarkdownOptions & {
    /** A trailing caret or settled message actions in the same reading surface. */
    after?: React.ReactNode
    /** The Markdown source. */
    children?: string | null
    /** The text is still arriving: the last block is repaired as it grows, and drawn as code until it settles. */
    streaming?: boolean
  }) {
  const inherited = React.useContext(MarkdownOptionsContext)
  const pipeline = grammar ?? inherited.pipeline
  // Split pipeline replies only once they have streamed (keeping blocks mounted across settle so
  // leading blocks never unmount/remount). At rest (history replies, file reader) a pipeline
  // renders as one whole document, identical to plain ReactMarkdown including root text nodes.
  const [everStreamed, setEverStreamed] = React.useState(streaming)
  if (streaming && !everStreamed) setEverStreamed(true)
  const shouldSplit = !pipeline || (Boolean(pipeline.splitBlocks) && everStreamed)
  const merged = React.useMemo(
    () =>
      pipeline?.components || inherited.components || components
        ? { ...KIT_COMPONENTS, ...pipeline?.components, ...inherited.components, ...components }
        : KIT_COMPONENTS,
    [pipeline?.components, inherited.components, components]
  )
  const cited = citations ?? inherited.citations
  const remark = React.useMemo(
    () => [
      ...(pipeline?.remarkPlugins ?? BASE_REMARK_PLUGINS),
      ...(cited?.length ? [remarkCitationMarkers] : []),
      ...(inherited.remarkPlugins ?? []),
      ...(remarkPlugins ?? []),
    ],
    [cited?.length, inherited.remarkPlugins, remarkPlugins, pipeline]
  )
  const settledBase = pipeline ? pipeline.rehypePlugins : undefined
  const streamingBase = pipeline ? pipeline.streamingRehypePlugins : undefined
  // A pipeline replaces the grammar, not the typesetting: a chip keeps its punctuation in every
  // Markdown, settled or streaming, so the kit's pass always runs after the pipeline's.
  const settledRehype = React.useMemo(
    () =>
      settledBase || inherited.rehypePlugins || rehypePlugins
        ? [...(settledBase ?? []), ...BASE_REHYPE_PLUGINS, ...(inherited.rehypePlugins ?? []), ...(rehypePlugins ?? [])]
        : BASE_REHYPE_PLUGINS,
    [settledBase, inherited.rehypePlugins, rehypePlugins]
  )
  const streamingRehype = React.useMemo(
    () =>
      streamingBase === settledBase
        ? settledRehype
        : streamingBase || inherited.rehypePlugins || rehypePlugins
          ? [...(streamingBase ?? []), ...BASE_REHYPE_PLUGINS, ...(inherited.rehypePlugins ?? []), ...(rehypePlugins ?? [])]
          : BASE_REHYPE_PLUGINS,
    [streamingBase, settledBase, settledRehype, inherited.rehypePlugins, rehypePlugins]
  )
  const blockRehype = blockRehypePlugins ?? inherited.blockRehypePlugins
  const source = children ?? ""
  const blocks = React.useMemo<[number, number][]>(
    () => (shouldSplit ? splitBlocks(source) : [[0, source.length]]),
    [source, shouldSplit]
  )
  const gaps = shouldSplit ? leftOut?.(blocks) : undefined
  if (blockRoots) blockRoots.current.length = blocks.length

  return (
    <Typography
      data-slot="markdown"
      data-streaming={streaming || undefined}
      size={size}
      className={cn("pk-markdown", className)}
      {...props}
    >
      {blocks.map(([start, end], index) => {
        const gap = gaps?.find(({ from, to }) => index >= from && index < to)
        if (gap) return index === gap.from ? gap.node : null
        const tail = streaming && index === blocks.length - 1
        const raw = source.slice(start, tail && pipeline && source[end] === "\n" ? end + 1 : end)
        return (
          <React.Fragment key={index}>
            {pipeline && index > 0 ? "\n" : null}
            <MarkdownBlock
              source={tail && !pipeline ? repairTail(raw) : raw}
              renderFence={renderFence ?? inherited.renderFence}
              index={index}
              roots={blockRoots}
              streaming={tail}
              components={merged}
              remarkPlugins={remark}
              rehypePlugins={tail ? streamingRehype : settledRehype}
              extraRehypePlugins={blockRehype?.(start, end)}
              citations={cited}
              blockTrailer={blockTrailer ?? inherited.blockTrailer}
            />
          </React.Fragment>
        )
      })}
      {after}
    </Typography>
  )
}

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)^ {0,3}\1[`~]*[ \t]*$/gm
const CODE_SPAN = /(`+)[^`\n]+\1/g
const PICTURE = /!\[[^\]\n]*\]\(\s*<?([^\s)>]+)/g

/**
 * How to fetch what a `Markdown` of this source draws later than its text, its pictures and its
 * diagrams, so that it stands in the first frame. Each promise resolves once it has the thing, or
 * knows that it can't be had; the list is empty when nothing is missing.
 */
function markdownAhead(source: string): (() => Promise<unknown>)[] {
  const missing: (() => Promise<unknown>)[] = []
  const text = source.replace(FENCE, (_, _fence, language: string, code: string) => {
    const draw = language === "mermaid" ? mermaidAhead(code) : null
    if (draw) missing.push(draw)
    return ""
  })
  for (const [, url] of text.replace(CODE_SPAN, "").matchAll(PICTURE)) {
    const src = defaultUrlTransform(url!)
    const load = src ? pictureAhead(src) : null
    if (load) missing.push(load)
  }
  return missing
}

export { Markdown, MarkdownProvider, markdownAhead, type CitationItem, type MarkdownBlockTrailer, type MarkdownOptions, type MarkdownPipeline, type MarkdownFence }
