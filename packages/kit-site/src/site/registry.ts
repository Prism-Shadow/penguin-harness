import type { ComponentType } from "react"

import { keep } from "./keep"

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

type Lang = "en" | "zh"

export interface PageModule {
  /** The demos the page shows, by name (vite.config.ts, rehypeDemos). */
  demos?: string[]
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

/** The front matter alone (vite.config.ts, pageMeta): the lists need every page's title, and none of its text. */
const componentFrontmatter = import.meta.glob<PageModule["frontmatter"]>("../content/components/*.mdx", { eager: true, query: "?meta", import: "default" })
const docFrontmatter = import.meta.glob<PageModule["frontmatter"]>("../content/docs/*.mdx", { eager: true, query: "?meta", import: "default" })
const patternFrontmatter = import.meta.glob<PageModule["frontmatter"]>("../content/patterns/*.mdx", { eager: true, query: "?meta", import: "default" })

const pages = {
  component: import.meta.glob<PageModule>("../content/components/*.mdx"),
  doc: import.meta.glob<PageModule>("../content/docs/*.mdx"),
  pattern: import.meta.glob<PageModule>("../content/patterns/*.mdx"),
  design: import.meta.glob<PageModule>("../content/design/*.mdx"),
}
export type PageKind = keyof typeof pages
const folders: Record<PageKind, string> = { component: "components", doc: "docs", pattern: "patterns", design: "design" }

const base = (p: string) => p.replace(/^.*\//, "").replace(/\.(tsx|mdx)$/, "")

export const exampleNames = new Set(Object.keys(exampleModules).map(base))

/** A demo in the reader's language, or null for a name no file has. */
export const loadExample = (name: string, lang: Lang = "en"): Promise<ComponentType | null> =>
  keep(`demo:${name}:${lang}`, async () => {
    const loader = (lang === "zh" ? exampleModulesZh : exampleModules)[`../examples/${name}.tsx`]
    if (!loader) return null
    const mod = await loader()
    return ((mod.default ?? Object.values(mod).find((v) => typeof v === "function")) as ComponentType | undefined) ?? null
  })

export const loadExampleSource = (name: string): Promise<string | null> =>
  keep(`source:${name}`, async () => (await exampleSources[`../examples/${name}.tsx`]?.()) ?? null)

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

/** The drawings of the pattern and design pages. */
export const loadArt = () => keep("art", () => import("./pattern-art"))

/** A page in the reader's language, `<slug>.zh.mdx` when there is one, with the demos it shows; null when there is none. */
export const loadPage = (kind: PageKind, slug: string, lang: Lang = "en"): Promise<PageModule | null> =>
  keep(`text:${kind}:${slug}:${lang}`, async () => {
    const file = `../content/${folders[kind]}/${slug}`
    const page = await ((lang === "zh" ? pages[kind][`${file}.zh.mdx`] : undefined) ?? pages[kind][`${file}.mdx`])?.()
    await Promise.all([kind === "pattern" || kind === "design" ? loadArt() : null, ...(page?.demos?.map((name) => loadExample(name, lang)) ?? [])])
    return page ?? null
  })

/** Whether a page has a Chinese version; pages without one say so in Chinese mode. */
export const hasZhPage = (kind: PageKind, slug: string) => `../content/${folders[kind]}/${slug}.zh.mdx` in pages[kind]
