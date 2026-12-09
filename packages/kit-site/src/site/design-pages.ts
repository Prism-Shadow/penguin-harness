/**
 * The Design section (/design): the pages people read for the rules agents follow. Most pages are
 * generated from packages/kit/DESIGN.md by scripts/gen-design.mjs, one page per group of `##`
 * sections named in `sections`; the English page renders DESIGN.md and the Chinese one DESIGN.zh.md.
 * A page with no `sections` is written by hand (`mdx`) or is a React page (`custom`).
 *
 * Data only, no imports: scripts/gen-design.mjs and scripts/lib/agent-docs.mjs read this file by
 * transpiling it.
 */
export type DesignPage = {
  slug: string
  title: { en: string; zh: string }
  description: { en: string; zh: string }
  /** The DESIGN.md `##` headings this page renders, in order. `(intro)` is the text before the first. */
  sections?: string[]
  /** Hand-written MDX at src/content/design/<slug>.mdx (and .zh.mdx). */
  mdx?: true
  /** A React page (src/pages/design-page.tsx picks it by slug), laid out wide with no TOC. */
  custom?: true
}

export const designGroups: { id: string; title: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "design", title: { en: "Design", zh: "设计" }, slugs: ["index", "principles"] },
  { id: "foundations", title: { en: "Foundations", zh: "基础" }, slugs: ["color", "tokens"] },
]

export const designPages: DesignPage[] = [
  {
    slug: "index",
    title: { en: "Overview", zh: "概览" },
    description: {
      en: "The design language of PenguinHarness: the rules agents follow when they build with the kit, with live examples.",
      zh: "PenguinHarness 的设计语言：Agent 用组件库构建界面时遵循的规则，附实时示例。",
    },
    mdx: true,
  },
  {
    slug: "principles",
    title: { en: "Principles", zh: "原则" },
    description: {
      en: "What the interface is for, the six principles behind every rule, and the things that are wrong here.",
      zh: "界面为何而做、每条规则背后的六条原则，以及在这里算错的做法。",
    },
    sections: ["(intro)", "Brief", "Principles", "Things that are wrong here"],
  },
  {
    slug: "color",
    title: { en: "Color", zh: "颜色" },
    description: {
      en: "A neutral palette with color kept for status and the brand mark, and every color token in light and dark.",
      zh: "中性色板，颜色只留给状态和品牌标志；以及每个颜色令牌在亮色与暗色下的取值。",
    },
    sections: ["Color"],
  },
  {
    slug: "tokens",
    title: { en: "Tokens", zh: "设计令牌" },
    description: {
      en: "Every color, type, radius and elevation token, live in the current mode.",
      zh: "每个颜色、字体、圆角和层级令牌，按当前明暗模式实时显示。",
    },
    custom: true,
  },
]

/** The URL of a design page. */
export const designRoute = (slug: string) => (slug === "index" ? "/design" : `/design/${slug}`)

/** The pages in sidebar order (prev / next walk this). */
export const designSequence = (): DesignPage[] =>
  designGroups.flatMap((g) => g.slugs.map((s) => designPages.find((p) => p.slug === s)!).filter(Boolean))
