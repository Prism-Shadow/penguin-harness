import type { ComponentType } from "react"

/** Demo modules, keyed by file name without extension (`button-demo`). */
const exampleModules = import.meta.glob<Record<string, unknown>>("../examples/*.tsx")
/**
 * The same demos with their copy in Chinese: the `?zh` import is compiled with the strings from
 * examples/zh.json (scripts/lib/demo-i18n.mjs, wired in vite.config.ts). The source shown under
 * View Code is the English file.
 */
const exampleModulesZh = import.meta.glob<Record<string, unknown>>("../examples/*.tsx", { query: "?zh" })
const exampleSources = import.meta.glob<string>("../examples/*.tsx", {
  query: "?raw",
  import: "default",
})

export interface PageModule {
  /** The text names sizes in pixels (vite.config.ts, rehypeStatesPixels). */
  statesPixels?: boolean
  default: ComponentType<{ components?: Record<string, unknown> }>
  frontmatter?: {
    title?: string
    titleZh?: string
    description?: string
    descriptionZh?: string
    order?: number
    /** A pattern page's group (src/site/pattern-groups.ts). */
    group?: string
    /** A pattern's card line on /patterns: what it covers, in a few words. */
    covers?: string
    coversZh?: string
  }
}

const componentPages = import.meta.glob<PageModule>("../content/components/*.mdx")
const componentFrontmatter = import.meta.glob<PageModule["frontmatter"]>(
  "../content/components/*.mdx",
  { eager: true, import: "frontmatter" }
)
const docPages = import.meta.glob<PageModule>("../content/docs/*.mdx")
const docFrontmatter = import.meta.glob<PageModule["frontmatter"]>("../content/docs/*.mdx", {
  eager: true,
  import: "frontmatter",
})

const designPageModules = import.meta.glob<PageModule>("../content/design/*.mdx")
const patternPages = import.meta.glob<PageModule>("../content/patterns/*.mdx")
const patternFrontmatter = import.meta.glob<PageModule["frontmatter"]>("../content/patterns/*.mdx", {
  eager: true,
  import: "frontmatter",
})

const base = (p: string) => p.replace(/^.*\//, "").replace(/\.(tsx|mdx)$/, "")

export const exampleNames = new Set(Object.keys(exampleModules).map(base))

export async function loadExample(name: string, lang: "en" | "zh" = "en"): Promise<ComponentType | null> {
  const loader = (lang === "zh" ? exampleModulesZh : exampleModules)[`../examples/${name}.tsx`]
  if (!loader) return null
  const mod = await loader()
  const fn = (mod.default ??
    Object.values(mod).find((v) => typeof v === "function")) as ComponentType | undefined
  return fn ?? null
}

export async function loadExampleSource(name: string): Promise<string | null> {
  const loader = exampleSources[`../examples/${name}.tsx`]
  return loader ? loader() : null
}

export interface PageEntry {
  slug: string
  title: string
  /**
   * The Chinese nav title of a docs guide page; pages without one show `title` in both languages.
   * Component pages never have one: a component's name is API, so it stays English in Chinese too.
   */
  titleZh?: string
  description: string
  /** The Chinese description line. Every component page has one; the page's .md stays English. */
  descriptionZh?: string
  /** Pages with an `order` come first, in that order; the rest follow by title. */
  order?: number
  /** A pattern page's group id (src/site/pattern-groups.ts). */
  group?: string
  covers?: string
  coversZh?: string
}

function entries(fm: Record<string, PageModule["frontmatter"]>): PageEntry[] {
  return Object.entries(fm)
    .filter(([p]) => !p.endsWith(".zh.mdx"))
    .map(([p, f]) => ({
      slug: base(p),
      title: f?.title ?? base(p),
      titleZh: f?.titleZh,
      description: f?.description ?? "",
      descriptionZh: f?.descriptionZh,
      order: f?.order,
      group: f?.group,
      covers: f?.covers,
      coversZh: f?.coversZh,
    }))
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.title.localeCompare(b.title))
}

export const components = entries(componentFrontmatter)
export const docs = entries(docFrontmatter)
/** Pattern pages, each in a group of src/site/pattern-groups.ts. Only written pages exist. */
export const patterns = entries(patternFrontmatter)

/** A pattern page in the reader's language: `<slug>.zh.mdx` when there is one, else the English page. */
export function loadPatternPage(slug: string, lang: "en" | "zh" = "en") {
  const zh = lang === "zh" ? patternPages[`../content/patterns/${slug}.zh.mdx`] : undefined
  return (zh ?? patternPages[`../content/patterns/${slug}.mdx`])?.() ?? null
}

/** A component page in the reader's language: `<slug>.zh.mdx` when there is one, else the English page. */
export function loadComponentPage(slug: string, lang: "en" | "zh" = "en") {
  const zh = lang === "zh" ? componentPages[`../content/components/${slug}.zh.mdx`] : undefined
  return (zh ?? componentPages[`../content/components/${slug}.mdx`])?.() ?? null
}

/** A docs page in the reader's language: `<slug>.zh.mdx` when there is one, else the English page. */
export function loadDocPage(slug: string, lang: "en" | "zh" = "en") {
  const zh = lang === "zh" ? docPages[`../content/docs/${slug}.zh.mdx`] : undefined
  return (zh ?? docPages[`../content/docs/${slug}.mdx`])?.() ?? null
}

/** Whether a page has a Chinese version; pages without one say so in Chinese mode. */
export function hasZhPage(kind: "component" | "doc" | "pattern", slug: string) {
  const dir = kind === "component" ? "components" : kind === "pattern" ? "patterns" : "docs"
  const pages = kind === "component" ? componentPages : kind === "pattern" ? patternPages : docPages
  return `../content/${dir}/${slug}.zh.mdx` in pages
}

/** A Design page in the reader's language (src/content/design, mostly generated from DESIGN.md). */
export function loadDesignPage(slug: string, lang: "en" | "zh" = "en") {
  const zh = lang === "zh" ? designPageModules[`../content/design/${slug}.zh.mdx`] : undefined
  return (zh ?? designPageModules[`../content/design/${slug}.mdx`])?.() ?? null
}

/** Whether a Design page has a Chinese version. */
export function hasZhDesignPage(slug: string) {
  return `../content/design/${slug}.zh.mdx` in designPageModules
}
